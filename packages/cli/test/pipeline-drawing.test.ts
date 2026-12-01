import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";

import { pipelineMap } from "./fixtures.ts";
import { makeHome, runCli, mapIn } from "./harness.ts";

describe("check on the pipeline map", () => {
  it.effect(
    "reports no warnings, as every played label has a clear spot",
    () =>
      Effect.gen(function* () {
        const pipelineMapFiles = yield* pipelineMap;
        const home = yield* makeHome(pipelineMapFiles);

        const result = yield* runCli(home, [
          "check",
          mapIn(home, "flake-pipeline").home,
        ]);

        assert.strictEqual(result.exitCode, 0, result.stdout + result.stderr);
        assert.include(result.stdout, ": 0 errors, 0 warnings.");
      }),
    30_000
  );
});
