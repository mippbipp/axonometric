import { assert, describe, it } from "@effect/vitest";
import { Effect, Exit } from "effect";

import { goTo } from "./browser.ts";

const pageFailing = (messages: ReadonlyArray<string>) => {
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

describe("going to a page", () => {
  it.live("tries again when Windows has no socket buffer left", () =>
    Effect.gen(function* () {
      const { page, tries } = pageFailing([
        "page.goto: net::ERR_NO_BUFFER_SPACE at http://127.0.0.1:1/",
      ]);

      const exit = yield* Effect.exit(goTo(page, "http://127.0.0.1:1/"));

      assert.isTrue(Exit.isSuccess(exit));
      assert.strictEqual(tries.length, 2);
    })
  );

  it.live("fails at once on any other error", () =>
    Effect.gen(function* () {
      const { page, tries } = pageFailing([
        "page.goto: net::ERR_CONNECTION_REFUSED at http://127.0.0.1:1/",
      ]);

      const exit = yield* Effect.exit(goTo(page, "http://127.0.0.1:1/"));

      assert.isTrue(Exit.isFailure(exit));
      assert.strictEqual(tries.length, 1);
    })
  );
});
