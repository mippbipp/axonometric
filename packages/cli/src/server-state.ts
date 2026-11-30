import { RecordedServer, ServerState } from "@axonometric/contracts";
import { Effect, FileSystem, Option, Schema } from "effect";
import { CliError } from "effect/cli";

import type { HomePaths } from "./home-paths.ts";
import { processIsAlive, stateFolder } from "./lock.ts";
import { cliVersion } from "./version.ts";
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
export class ServerVersionDiffers extends Schema.TaggedError<
  ServerVersionDiffers,
  { readonly brand: unique symbol }
>()("ServerVersionDiffers", {
  pid: Schema.Int,
  release: Schema.String,
  url: Schema.String,
}) {
  public override get [CliError.userMessage]() {
    return `The server at ${this.url}, process ${this.pid}, was started by ${this.release}, and this is axonometric ${cliVersion}. Stop it with kill ${this.pid}, or Ctrl-C where it runs, then run axonometric serve again.`;
  }
}

/** Fails with `ServerVersionDiffers` unless `version` is this CLI's. */
const sameVersion = (
  server: Pick<ServerState, "pid" | "url">,
  version: string | undefined
): Effect.Effect<void, ServerVersionDiffers> =>
  version === cliVersion
    ? Effect.void
    : Effect.fail(
        ServerVersionDiffers.make({
          pid: server.pid,
          release:
            version === undefined
              ? "an older axonometric"
              : `axonometric ${version}`,
          url: server.url,
        })
      );

/**
 * Fails with `ServerVersionDiffers` unless the server's reply names this
 * CLI's release, so a server swapped in after the state file was read is
 * refused too.
 */
export const repliedSameVersion = Effect.fnUntraced(function* (
  server: Pick<ServerState, "pid" | "url">,
  reply: { readonly version: string }
) {
  yield* sameVersion(server, reply.version);
});

/**
 * The server running for the map, if there is one and this CLI's release
 * started it. A server of another release fails with `ServerVersionDiffers`.
 */
export const sameVersionServer = Effect.fnUntraced(function* (
  paths: HomePaths
) {
  const server = yield* runningServer(paths);

  if (Option.isNone(server)) {
    return Option.none<ServerState>();
  }

  yield* sameVersion(server.value, server.value.version);

  return Option.some<ServerState>({ ...server.value, version: cliVersion });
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
