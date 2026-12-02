import {
  Array as Arr,
  Cause,
  Duration,
  Effect,
  FileSystem,
  Option,
  Path,
  Predicate,
  Schedule,
  Schema,
} from "effect";
import { CliError } from "effect/cli";

export class OutputExists extends Schema.TaggedError<
  OutputExists,
  { readonly brand: unique symbol }
>()("OutputExists", { file: Schema.String }) {}

export class PutBackFailed extends Schema.TaggedError<
  PutBackFailed,
  { readonly brand: unique symbol }
>()("PutBackFailed", {
  cause: Schema.Defect(),
  files: Schema.NonEmptyArray(Schema.String),
}) {
  public override get [CliError.userMessage]() {
    return `A write failed with ${String(this.cause)}, and putting back the files already written also failed. These files may hold the new content: ${Arr.join(this.files, ", ")}.`;
  }
}

export interface Output {
  readonly content: string | Uint8Array;
  readonly exclusive?: boolean;
  readonly file: string;
}

const renameRetries = Schedule.exponential(Duration.millis(10)).pipe(
  Schedule.modifyDelay(({ duration }) =>
    Effect.succeed(Duration.min(duration, Duration.millis(100)))
  ),
  Schedule.upTo({ duration: Duration.seconds(2) })
);

/**
 * The error codes of a rename that failed because another process holds the
 * target open. Windows refuses to replace a file that is open elsewhere, with `EPERM`,
 * `EACCES` or `EBUSY`, and an editor, a page, a virus scanner or another
 * `axonometric` command can hold any output open for a moment.
 */
const heldOpenCodes = new Set(["EPERM", "EACCES", "EBUSY"]);

const renameInto = (temporary: string, file: string) =>
  FileSystem.FileSystem.use((fs) => fs.rename(temporary, file)).pipe(
    process.platform === "win32"
      ? Effect.retry({
          schedule: renameRetries,
          while: ({ reason }) =>
            Predicate.hasProperty(reason.cause, "code") &&
            heldOpenCodes.has(String(reason.cause.code)),
        })
      : (effect) => effect
  );

const currentContent = (file: string) =>
  FileSystem.FileSystem.use((fs) => fs.readFileString(file)).pipe(
    Effect.asSome,
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone)
  );

export const writeAll = Effect.fnUntraced(function* (
  outputs: ReadonlyArray<Output>
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const staged = Arr.map(outputs, ({ content, exclusive, file }) => ({
    content,
    exclusive: exclusive === true,
    file,
    temporary: `${file}.${process.pid}.tmp`,
  }));

  const removeTemporaries = Effect.forEach(
    staged,
    ({ temporary }) => fs.remove(temporary).pipe(Effect.ignore),
    { concurrency: 1, discard: true }
  );

  yield* Effect.gen(function* () {
    yield* Effect.forEach(
      staged,
      ({ content, file, temporary }) =>
        fs
          .makeDirectory(path.dirname(file), { recursive: true })
          .pipe(
            Effect.andThen(
              Predicate.isString(content)
                ? fs.writeFileString(temporary, content)
                : fs.writeFile(temporary, content)
            )
          ),
      { concurrency: 1, discard: true }
    );

    const before = yield* Effect.forEach(
      staged,
      ({ file }) => currentContent(file),
      { concurrency: 1 }
    );

    const taken = Arr.findFirst(
      Arr.zip(staged, before),
      ([{ exclusive }, old]) => exclusive && Option.isSome(old)
    );

    yield* Option.match(taken, {
      onNone: () => Effect.void,
      onSome: ([{ file }]) => OutputExists.make({ file }),
    });

    const renamed: Array<number> = [];

    const putBack = Effect.suspend(() =>
      Effect.forEach(
        Arr.reverse(renamed),
        (index) => {
          const target = staged[index];
          const old = before[index];

          return target === undefined || old === undefined
            ? Effect.succeedNone
            : Option.match(old, {
                onNone: () => fs.remove(target.file),
                onSome: (text) =>
                  fs
                    .writeFileString(target.temporary, text)
                    .pipe(
                      Effect.andThen(renameInto(target.temporary, target.file))
                    ),
              }).pipe(
                Effect.as(Option.none<string>()),
                Effect.catchTag("PlatformError", () =>
                  Effect.succeedSome(target.file)
                )
              );
        },
        { concurrency: 1 }
      )
    ).pipe(Effect.map(Arr.getSomes), Effect.uninterruptible);

    yield* Effect.forEach(
      staged,
      ({ file, temporary }, index) =>
        renameInto(temporary, file).pipe(
          Effect.tap(() => Effect.sync(() => renamed.push(index)))
        ),
      { concurrency: 1, discard: true }
    ).pipe(
      Effect.onErrorIf(Predicate.not(Cause.hasFails), () => putBack),
      Effect.catchTag("PlatformError", (cause) =>
        putBack.pipe(
          Effect.flatMap((files) =>
            Arr.isReadonlyArrayNonEmpty(files)
              ? Effect.fail<typeof cause | PutBackFailed>(
                  PutBackFailed.make({ cause, files })
                )
              : Effect.fail(cause)
          )
        )
      )
    );
  }).pipe(Effect.onError(() => removeTemporaries));
});
