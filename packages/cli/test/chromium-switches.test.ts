import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect, Option, String as Str } from "effect";

import { browserCommandLine } from "./browser.ts";

const featuresIn = (commandLine: string, switchName: string) =>
  Option.match(
    Arr.findLast(Str.split(" ")(commandLine), Str.startsWith(switchName)),
    {
      onNone: () => [],
      onSome: (last) => Str.split(",")(Str.slice(switchName.length)(last)),
    }
  );

describe("the page tests' Chromium", () => {
  it.live(
    "keeps random local ports off, which fail loopback connects on Windows, and WebMCP on",
    () =>
      Effect.gen(function* () {
        const commandLine = yield* browserCommandLine;

        assert.include(
          featuresIn(commandLine, "--disable-features="),
          "TcpPortRandomizationWin"
        );
        assert.include(featuresIn(commandLine, "--enable-features="), "WebMCP");
      })
  );
});
