import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect, String as Str } from "effect";

import { browserCommandLine } from "./browser.ts";

const featuresIn = (commandLine: string, switchName: string) =>
  Arr.flatMap(Str.split(" ")(commandLine), (part) =>
    Str.startsWith(switchName)(part)
      ? Str.split(",")(Str.slice(switchName.length)(part))
      : []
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
