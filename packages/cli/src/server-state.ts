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
export const runningServer = Effect.fnUntraced(function* (paths: HomePaths) {
  const text = yield* readText(paths.serverStateFile);

  return Option.filter(Option.flatMap(text, decodeState), (state) =>
    processIsAlive(state.pid)
  );
});

/** A server another axonometric version started is running for the map. */
export class ServerVersionDiffers extends Schema.TaggedError<
  ServerVersionDiffers,
  { readonly brand: unique symbol }
>()("ServerVersionDiffers", {
  pid: Schema.Int,
  url: Schema.String,
  version: Schema.optionalKey(Schema.String),
}) {
  public override get [CliError.userMessage]() {
    const started =
      this.version === undefined
        ? "an older axonometric"
        : `axonometric ${this.version}`;

    return `The server at ${this.url}, process ${this.pid}, was started by ${started}, and this is axonometric ${cliVersion}. Stop it with Ctrl-C, or kill ${this.pid}, then run axonometric serve again.`;
  }
}

/**
 * The server running for the map, if there is one and this CLI's version
 * started it. A server of another version fails with `ServerVersionDiffers`,
 * so the CLI never reads replies shaped by another version.
 */
export const sameVersionServer = Effect.fnUntraced(function* (
  paths: HomePaths
) {
  const server = yield* runningServer(paths);

  if (Option.isNone(server)) {
    return Option.none<ServerState>();
  }

  const { pid, since, url, version } = server.value;

  if (version === cliVersion) {
    return Option.some<ServerState>({ pid, since, url, version });
  }

  return yield* version === undefined
    ? ServerVersionDiffers.make({ pid, url })
    : ServerVersionDiffers.make({ pid, url, version });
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
