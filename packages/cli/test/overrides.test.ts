import { LayoutFile } from "@axonometric/contracts";
import type { GridPoint } from "@axonometric/contracts";
import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect, Schema, String as Str } from "effect";

import { minimalMap } from "./fixtures.ts";
import type { HomeFiles } from "./harness.ts";
import { buildAndOpen, makeHome, runCli, mapKeys, mapIn } from "./harness.ts";

const { layoutFile } = mapKeys("pipeline");

const decodeLayout = Schema.decodeUnknownEffect(LayoutFile);

const encodeLayout = Schema.encodeEffect(LayoutFile);

const encodeRaw = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));

const goodOverride: ReadonlyArray<GridPoint> = [
  { x: 2, y: 5 },
  { x: 3, y: 5 },
  { x: 3, y: 1 },
  { x: 4, y: 1 },
];

const withRoutes = Effect.fnUntraced(function* (
  routes: Readonly<Record<string, ReadonlyArray<GridPoint>>>
) {
  const files = yield* minimalMap;
  const saved = yield* decodeLayout(files[layoutFile] ?? "");

  const changed: HomeFiles = {
    ...files,
    [layoutFile]: yield* encodeLayout({ ...saved, routes }),
  };

  return changed;
});

const withRawRoutes = Effect.fnUntraced(function* (
  routes: Readonly<Record<string, ReadonlyArray<GridPoint>>>
) {
  const files = yield* minimalMap;
  const saved = yield* decodeLayout(files[layoutFile] ?? "");

  const changed: HomeFiles = {
    ...files,
    [layoutFile]: `${yield* encodeRaw({ ...saved, routes })}\n`,
  };

  return changed;
});

const checkIn = Effect.fnUntraced(function* (files: HomeFiles) {
  const home = yield* makeHome(files);

  return yield* runCli(home, ["check", mapIn(home, "pipeline").home]);
});

describe("route overrides", () => {
  it.effect("check passes an override that runs edge to edge", () =>
    Effect.gen(function* () {
      const routedFiles = yield* withRoutes({ "h-update": goodOverride });
      const result = yield* checkIn(routedFiles);

      assert.strictEqual(result.exitCode, 0, result.stdout + result.stderr);
      assert.include(result.stdout, ": 0 errors, 0 warnings.");
    })
  );

  it.effect.each([
    {
      broken: "too many points",
      route: Arr.makeBy(201, (index) => ({
        x: 2 + Math.ceil(index / 2) / 2,
        y: 5 + Math.floor(index / 2) / 2,
      })),
      says: "expected at most 200 points",
    },
    {
      broken: "a point far off the map",
      route: [
        { x: 2, y: 5 },
        { x: 5000, y: 5 },
      ],
      says: "within 1000 units of the origin",
    },
  ])("check rejects an override with $broken", ({ route, says }) =>
    Effect.gen(function* () {
      const routedFiles = yield* withRawRoutes({ "h-update": route });
      const result = yield* checkIn(routedFiles);

      assert.notStrictEqual(result.exitCode, 0);
      assert.include(result.stdout, says);
    })
  );

  it.effect("check rejects an override that starts off its structure", () =>
    Effect.gen(function* () {
      const routedFiles = yield* withRoutes({
        "h-update": [
          { x: 1, y: 5 },
          { x: 3, y: 5 },
          { x: 3, y: 1 },
          { x: 4, y: 1 },
        ],
      });

      const result = yield* checkIn(routedFiles);

      assert.notStrictEqual(result.exitCode, 0);
      assert.include(
        result.stdout,
        'error layout.json routes["h-update"]: hop "h-update"\'s route override starts at (1, 5), which isn\'t on the edge of "updater" at x 0–2, y 4–6. Move its first point onto that footprint\'s edge.'
      );
    })
  );

  it.live("build draws a hop along its override", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const routedFiles = yield* withRoutes({ "h-update": goodOverride });
        const { page } = yield* buildAndOpen(routedFiles, "pipeline");

        const drawn = yield* Effect.promise((): Promise<string> =>
          page.evaluate(
            `document.querySelector('[data-hop="h-update"]').dataset.route`
          )
        );

        const ground = Arr.map(Str.split(drawn, " "), (pair) => {
          const [sx, sy] = Arr.map(Str.split(pair, ","), Number);
          const across = (sx ?? 0) / 36;
          const down = (sy ?? 0) / 18;

          return { x: (across + down) / 2, y: (down - across) / 2 };
        });

        assert.deepStrictEqual(ground, goodOverride);
      })
    )
  );
});
