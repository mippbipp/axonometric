import { Layout, MapData } from "@axonometric/contracts";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";

import { draftChecker } from "../../editor/src/draft-check.ts";
import type { DraftAnswer } from "../../editor/src/draft-check.ts";

const decodeData = Schema.decodeUnknownEffect(
  Schema.Struct({ default: MapData })
);

const decodeLayout = Schema.decodeUnknownEffect(
  Schema.Struct({ default: Layout })
);

const shapesState = Effect.gen(function* () {
  const folder = new URL("fixtures/shapes/map/", import.meta.url);

  const dataModule: unknown = yield* Effect.promise(
    () => import(new URL("data.mjs", folder).href)
  );
  const { default: data } = yield* decodeData(dataModule);

  const layoutModule: unknown = yield* Effect.promise(
    () =>
      import(new URL("layout.json", folder).href, {
        with: { type: "json" },
      })
  );
  const { default: layout } = yield* decodeLayout(layoutModule);

  return { data, layout };
}).pipe(Effect.orDie);

describe("the add form's checker", () => {
  it.live(
    "answers nothing more once the form stops it mid-search",
    () =>
      Effect.gen(function* () {
        const { data, layout } = yield* shapesState;
        const answers: Array<DraftAnswer> = [];
        const checker = draftChecker((found) => {
          answers.push(found);
        });

        checker.map({ data, kind: "draft map", layout, shown: layout });
        checker.ask({
          ask: 1,
          draft: {
            group: "people",
            name: "Checker stop probe",
            shape: "box",
            status: "planned",
          },
          kind: "draft ask",
          picked: null,
        });

        yield* Effect.sleep("300 millis");
        assert.deepStrictEqual(answers, [], "nothing answered yet");
        checker.stop();

        yield* Effect.sleep("10 seconds");
        assert.deepStrictEqual(answers, []);
      }),
    60_000
  );
});
