import { Effect, FileSystem, Path, Schema } from "effect";
import { CliError } from "effect/cli";

export class EditorNotBuilt extends Schema.TaggedError<
  EditorNotBuilt,
  { readonly brand: unique symbol }
>()("EditorNotBuilt", { file: Schema.String }) {
  public override get [CliError.userMessage]() {
    return `The editor page isn't built: ${this.file} is missing. Run pnpm build first.`;
  }
}

export const editorPage = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  const file = path.join(
    import.meta.dirname,
    "..",
    "..",
    "editor",
    "dist",
    "index.html"
  );

  return yield* fs
    .readFileString(file)
    .pipe(Effect.mapError(() => EditorNotBuilt.make({ file })));
});
