import { assert, describe, it } from "@effect/vitest";
import {
  Console,
  Effect,
  Exit,
  Layer,
  PlatformError,
  Sink,
  Stream,
} from "effect";
import { ChildProcessSpawner } from "effect/process";

import { OpenerFailed, openBrowser } from "../src/open-browser.ts";
import { openBrowserOrSay } from "../src/serve.ts";

const exitingWith = (code: number) => {
  const exitCode = Effect.succeed(ChildProcessSpawner.ExitCode(code));

  return Layer.succeed(ChildProcessSpawner.ChildProcessSpawner)(
    ChildProcessSpawner.make(() =>
      Effect.succeed(
        ChildProcessSpawner.makeHandle({
          all: Stream.empty,
          exitCode,
          getInputFd: () => Sink.drain,
          getOutputFd: () => Stream.empty,
          isRunning: Effect.succeed(false),
          kill: () => Effect.void,
          pid: ChildProcessSpawner.ProcessId(1),
          stderr: Stream.empty,
          stdin: Sink.drain,
          stdout: Stream.empty,
          unref: Effect.succeed(Effect.void),
        })
      )
    )
  );
};

const notSpawning = Layer.succeed(ChildProcessSpawner.ChildProcessSpawner)(
  ChildProcessSpawner.make(() =>
    Effect.fail(
      // @effect-diagnostics-next-line unstableApiUsage:off -- the test builds the error a failed spawn raises, and only PlatformError constructs one
      PlatformError.systemError({
        _tag: "NotFound",
        method: "spawn",
        module: "ChildProcess",
      })
    )
  )
);

const url = "http://127.0.0.1:5178";

describe("opening the browser", () => {
  it.effect("succeeds when the opener exits 0", () =>
    Effect.gen(function* () {
      const exit = yield* openBrowser(url).pipe(
        Effect.provide(exitingWith(0)),
        Effect.exit
      );

      assert.isTrue(Exit.isSuccess(exit));
    })
  );

  it.effect("fails with OpenerFailed when the opener exits non-zero", () =>
    Effect.gen(function* () {
      const failure = yield* openBrowser(url).pipe(
        Effect.provide(exitingWith(3)),
        Effect.flip
      );

      assert.instanceOf(failure, OpenerFailed);
    })
  );

  it.effect("fails with OpenerFailed when the opener can't start", () =>
    Effect.gen(function* () {
      const failure = yield* openBrowser(url).pipe(
        Effect.provide(notSpawning),
        Effect.flip
      );

      assert.instanceOf(failure, OpenerFailed);
    })
  );

  it.effect(
    "serve says to open the URL by hand when the opener fails, and goes on",
    () =>
      Effect.gen(function* () {
        const errors: Array<unknown> = [];
        const console: Console.Console = {
          ...globalThis.console,
          error: (...args: ReadonlyArray<unknown>) => {
            errors.push(...args);
          },
        };

        const exit = yield* openBrowserOrSay(url).pipe(
          Effect.provide(exitingWith(3)),
          Effect.provideService(Console.Console, console),
          Effect.exit
        );

        assert.isTrue(Exit.isSuccess(exit));
        assert.deepStrictEqual(errors, [
          `serve could not open a browser. Open ${url} yourself.`,
        ]);
      })
  );
});
