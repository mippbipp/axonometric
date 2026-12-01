import { RecordedServer, ServerState } from "@axonometric/contracts";
import { Effect, FileSystem, Option, Schema } from "effect";
import { CliError } from "effect/cli";
import { dual } from "effect/Function";

import type { HomePaths } from "./home-paths.ts";
import { processIsAlive, stateFolder } from "./lock.ts";
import { cliRelease } from "./release.ts";
import { writeAll } from "./write-files.ts";

const decodeState = Schema.decodeUnknownOption(
  Schema.fromJsonString(RecordedServer)
);

const encodeState = Schema.encodeEffect(Schema.fromJsonString(ServerState));

/** The state file's text, or nothing when there's no file. */
const readText = Effect.fnUntraced(function* (file: string) {
  const fs = yield* FileSystem.FileSystem;

  return yield* fs.readFileString(file).pipe(
    Effect.asSome,
    Effect.catchReason("PlatformError", "NotFound", () =>
      Effect.succeed(Option.none<string>())
    )
  );
});

/**
 * The server running for the map in the home folder, if there is one, as
 * its state file records it. A state file that doesn't decode, or whose
 * process has exited, counts as no server.
 */
const runningServer = Effect.fnUntraced(function* (paths: HomePaths) {
  const text = yield* readText(paths.serverStateFile);

  return Option.filter(Option.flatMap(text, decodeState), (state) =>
    processIsAlive(state.pid)
  );
});

/**
 * A server another axonometric release started is running for the map. Its
 * replies and pages may not match this CLI's, so the CLI uses none of them.
 */
export class ServerReleaseDiffers extends Schema.TaggedError<
  ServerReleaseDiffers,
  { readonly brand: unique symbol }
>()("ServerReleaseDiffers", {
  pid: Schema.Int,
  release: Schema.String,
  url: Schema.String,
}) {
  public override get [CliError.userMessage]() {
    return `The server at ${this.url}, process ${this.pid}, was started by ${this.release}, and this is axonometric ${cliRelease}. Ask the engineer before you stop it with kill ${this.pid}, then run axonometric serve again.`;
  }
}

/** Where a server runs, as a refusal names it. */
type ServerAt = Pick<ServerState, "pid" | "url">;

/**
 * Fails with `ServerReleaseDiffers` unless `release` is this CLI's. `status`
 * checks the state file's release and then the reply's, so a server swapped
 * in after the state file was read is refused too.
 */
export const sameRelease: {
  (
    release: Option.Option<string>
  ): (server: ServerAt) => Effect.Effect<void, ServerReleaseDiffers>;
  (
    server: ServerAt,
    release: Option.Option<string>
  ): Effect.Effect<void, ServerReleaseDiffers>;
} = dual(
  2,
  (
    server: ServerAt,
    release: Option.Option<string>
  ): Effect.Effect<void, ServerReleaseDiffers> =>
    Option.contains(release, cliRelease)
      ? Effect.void
      : Effect.fail(
          ServerReleaseDiffers.make({
            pid: server.pid,
            release: Option.match(release, {
              onNone: () => "an older axonometric",
              onSome: (named) => `axonometric ${named}`,
            }),
            url: server.url,
          })
        )
);

/**
 * The server running for the map, if there is one and this CLI's release
 * started it. A server of another release fails with `ServerReleaseDiffers`.
 */
export const sameReleaseServer = Effect.fnUntraced(function* (
  paths: HomePaths
) {
  const server = yield* runningServer(paths);

  if (Option.isNone(server)) {
    return Option.none<ServerState>();
  }

  yield* sameRelease(
    server.value,
    Option.fromUndefinedOr(server.value.version)
  );

  return Option.some<ServerState>({ ...server.value, version: cliRelease });
});

/**
 * Writes `state` to the state file, replacing any file a dead server left,
 * and removes it again when the scope closes, unless another server has
 * replaced it by then.
 */
export const recordServer = Effect.fnUntraced(function* (
  paths: HomePaths,
  state: ServerState
) {
  const fs = yield* FileSystem.FileSystem;
  const file = paths.serverStateFile;

  yield* stateFolder(paths);

  const content = yield* encodeState(state);

  yield* Effect.acquireRelease(writeAll([{ content, file }]), () =>
    readText(file).pipe(
      Effect.flatMap((current) =>
        Option.contains(current, content) ? fs.remove(file) : Effect.void
      ),
      Effect.ignore
    )
  );
});
