import { assert, describe, it } from "@effect/vitest";
import { Result, Schema } from "effect";

import { hopPreviewId } from "../src/hop-preview-route.ts";
import { spotProbeId } from "../src/structure-effects.ts";
import { idText } from "../src/text-schemas.ts";

describe("probe ids", () => {
  it("are ids idText refuses, so no map can hold one", () => {
    const decode = Schema.decodeResult(idText("structure"));

    for (const probe of [hopPreviewId, spotProbeId]) {
      assert.isTrue(Result.isFailure(decode(probe)), JSON.stringify(probe));
    }
  });
});
