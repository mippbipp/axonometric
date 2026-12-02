import { assert, describe, it } from "@effect/vitest";
import { Effect, Exit, Fiber, Option } from "effect";
import { TestClock } from "effect/testing";

import { goTo } from "./browser.ts";

const noBufferSpace =
  "page.goto: net::ERR_NO_BUFFER_SPACE at http://127.0.0.1:1/";

const pageThatFailsWith = (messages: ReadonlyArray<string>) => {
  const tries: Array<string> = [];

  return {
    page: {
      goto: (url: string) => {
        const message = messages[tries.length];

        tries.push(url);

        return message === undefined
          ? Promise.resolve(null)
          : Promise.reject(new Error(message));
      },
    },
    tries,
  };
};

const goToWith = Effect.fnUntraced(function* (messages: ReadonlyArray<string>) {
  const { page, tries } = pageThatFailsWith(messages);
  let resets = 0;
  const fiber = yield* Effect.forkChild(
    goTo(page, "http://127.0.0.1:1/", () => {
      resets += 1;
    })
  );

  yield* TestClock.adjust("10 seconds");

  const exit = yield* Fiber.await(fiber);

  return { exit, resets, tries: tries.length };
});

describe("going to a page", () => {
  it.effect(
    "tries again from a clean slate when Windows has no socket buffer left",
    () =>
      Effect.gen(function* () {
        const { exit, resets, tries } = yield* goToWith([
          noBufferSpace,
          noBufferSpace,
        ]);

        assert.isTrue(Exit.isSuccess(exit));
        assert.strictEqual(tries, 3);
        assert.strictEqual(resets, 3);
      })
  );

  it.effect("gives up after three tries with no socket buffer", () =>
    Effect.gen(function* () {
      const { exit, tries } = yield* goToWith([
        noBufferSpace,
        noBufferSpace,
        noBufferSpace,
      ]);

      assert.isTrue(Exit.isFailure(exit));
      assert.strictEqual(tries, 3);
    })
  );

  it.effect("fails at once on another error, whatever its URL holds", () =>
    Effect.gen(function* () {
      const { exit, tries } = yield* goToWith([
        "page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:1/?q=net::ERR_NO_BUFFER_SPACE ",
      ]);

      assert.deepStrictEqual(
        Option.map(Exit.findErrorOption(exit), ({ _tag }) => _tag),
        Option.some("GotoFailed")
      );
      assert.strictEqual(tries, 1);
    })
  );
});
