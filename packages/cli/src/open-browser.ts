import { Effect, Schema } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

const Exited = Schema.TaggedStruct("Exited", { code: Schema.Int });

const NotStarted = Schema.TaggedStruct("NotStarted", {
  cause: Schema.Defect(),
});

export class OpenerFailed extends Schema.TaggedError<
  OpenerFailed,
  { readonly brand: unique symbol }
>()("OpenerFailed", { reason: Schema.Union([Exited, NotStarted]) }) {}

/**
 * The command that opens `url` in the system's browser. None runs through a
 * shell, so nothing in the URL is parsed as a command. On Windows,
 * `url.dll,FileProtocolHandler` hands the URL to the default browser as it
 * is, where `cmd /c start` would reparse it.
 */
const openCommand = (url: string) => {
  if (process.platform === "darwin") {
    return ChildProcess.make("open", [url]);
  }

  return process.platform === "win32"
    ? ChildProcess.make("rundll32", ["url.dll,FileProtocolHandler", url], {
        windowsHide: true,
      })
    : ChildProcess.make("xdg-open", [url]);
};

export const openBrowser = (url: string) =>
  ChildProcessSpawner.ChildProcessSpawner.use((spawner) =>
    spawner.exitCode(openCommand(url))
  ).pipe(
    Effect.flatMap((code) =>
      Number(code) === 0
        ? Effect.void
        : Effect.fail(
            OpenerFailed.make({
              reason: { _tag: "Exited", code: Number(code) },
            })
          )
    ),
    Effect.catchTag("PlatformError", (cause) =>
      Effect.fail(OpenerFailed.make({ reason: { _tag: "NotStarted", cause } }))
    )
  );
