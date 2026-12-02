import { assert, describe, it } from "@effect/vitest";
import { Effect, Result, Schema } from "effect";

import { hopPreviewId } from "../src/hop-preview-route.ts";
import { MapData } from "../src/map-data.ts";
import { spotProbeId } from "../src/structure-effects.ts";
import { idText } from "../src/text-schemas.ts";
import { fixture } from "./fixture-maps.ts";

describe("probe ids", () => {
  it("are ids idText refuses", () => {
    const decode = Schema.decodeResult(idText("structure"));

    for (const probe of [hopPreviewId, spotProbeId]) {
      assert.isTrue(Result.isFailure(decode(probe)), JSON.stringify(probe));
    }
  });

  it.effect("are ids no map can hold", () =>
    Effect.gen(function* () {
      const { data } = yield* fixture("review");
      const decode = Schema.decodeResult(MapData);
      const structure = yield* Effect.fromNullishOr(data.structures[0]);
      const hop = yield* Effect.fromNullishOr(data.hops[0]);

      assert.isTrue(Result.isSuccess(decode(data)));

      for (const [name, probe] of [
        ["hop preview", hopPreviewId],
        ["spot probe", spotProbeId],
      ] as const) {
        assert.isTrue(
          Result.isFailure(
            decode({
              ...data,
              structures: [...data.structures, { ...structure, id: probe }],
            })
          ),
          `a structure with the ${name} id`
        );
        assert.isTrue(
          Result.isFailure(
            decode({ ...data, hops: [...data.hops, { ...hop, id: probe }] })
          ),
          `a hop with the ${name} id`
        );
      }
    })
  );
});
