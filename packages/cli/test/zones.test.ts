import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect, Order } from "effect";
import type { Page } from "playwright";

import { attributesOf, showView, waitFor } from "./browser.ts";
import { fullMap } from "./fixtures.ts";
import { buildAndOpen } from "./harness.ts";

const reviewPage = Effect.gen(function* () {
  const fullMapFiles = yield* fullMap;

  return yield* buildAndOpen(fullMapFiles, "review");
});

const drawnZones = (page: Page) =>
  attributesOf(page, "[data-zone]", "data-zone").pipe(
    Effect.map((ids) => Arr.sort(ids, Order.String))
  );

const goToLast = Effect.fnUntraced(function* (page: Page) {
  yield* Effect.promise(() =>
    page.locator('[data-chapter-rail] button[data-chapter="c-all"]').click()
  );
  yield* Effect.promise(() =>
    page.locator('[data-walkthrough][data-chapter="c-all"]').waitFor()
  );
});

const stacksOverZones = `(() => {
  const viewport = document.querySelector("[data-viewport]");
  const toScreen = (point) => new DOMPoint(point.x, point.y).matrixTransform(viewport.getScreenCTM());
  const spots = [
    ...[...document.querySelectorAll("[data-structure]")].map((structure) => {
      const box = structure.getBoundingClientRect();

      return { id: "box:" + structure.dataset.structure, element: structure, x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }),
    ...[...document.querySelectorAll("[data-hop]")].map((hop) => {
      const [a, b] = hop.dataset.route.split(" ").slice(0, 2).map((pair) => {
        const [x, y] = pair.split(",").map(Number);

        return toScreen({ x, y });
      });

      return { id: "hop:" + hop.dataset.hop, element: hop, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }),
  ];

  return spots.flatMap(({ id, element, x, y }) => {
    const stack = document.elementsFromPoint(x, y);
    const zone = stack.findIndex((under) => under.closest("[data-zone]") !== null);
    const own = stack.findIndex((under) => element.contains(under));

    return zone === -1 ? [] : [{ id, onTop: own !== -1 && own < zone }];
  });
})()`;

const titleCasing = `[...document.querySelectorAll("[data-zone] [data-zone-title]")].map((title) => [
  title.textContent,
  getComputedStyle(title).textTransform,
])`;

interface Spot {
  readonly id: string;
  readonly onTop: boolean;
}

interface TitleReport {
  readonly insideOwn: boolean;
  readonly overOtherZones: ReadonlyArray<string>;
  readonly zone: string;
}

const titleReports = `(() => {
  const toScreen = (element, points) => {
    const matrix = element.getScreenCTM();

    return points.map((point) => {
      const at = new DOMPoint(point.x, point.y).matrixTransform(matrix);

      return { x: at.x, y: at.y };
    });
  };

  const boxOf = (element) => {
    const box = element.getBBox();

    return toScreen(element, [
      { x: box.x, y: box.y },
      { x: box.x + box.width, y: box.y },
      { x: box.x + box.width, y: box.y + box.height },
      { x: box.x, y: box.y + box.height },
    ]);
  };

  const inside = (polygon, point) => {
    const signs = polygon.map((corner, index) => {
      const next = polygon[(index + 1) % polygon.length];

      return Math.sign(
        (next.x - corner.x) * (point.y - corner.y) -
          (next.y - corner.y) * (point.x - corner.x)
      );
    });

    return signs.every((sign) => sign >= 0) || signs.every((sign) => sign <= 0);
  };

  const axes = (polygon) =>
    polygon.map((corner, index) => {
      const next = polygon[(index + 1) % polygon.length];

      return { x: next.y - corner.y, y: corner.x - next.x };
    });

  const overlap = (a, b) =>
    [...axes(a), ...axes(b)].every((axis) => {
      const along = (polygon) => polygon.map((p) => p.x * axis.x + p.y * axis.y);
      const first = along(a);
      const second = along(b);

      return (
        Math.min(...first) < Math.max(...second) - 1e-6 &&
        Math.min(...second) < Math.max(...first) - 1e-6
      );
    });

  const zones = [...document.querySelectorAll("[data-zone]")];
  const outlineOf = (zone) => {
    const shape = zone.querySelector("[data-zone-plate]");

    return toScreen(shape, [...shape.points]);
  };

  return zones.map((zone) => {
    const title = boxOf(zone.querySelector("[data-zone-title]"));

    return {
      zone: zone.dataset.zone,
      insideOwn: title.every((point) => inside(outlineOf(zone), point)),
      overOtherZones: zones
        .filter((other) => other !== zone && overlap(title, outlineOf(other)))
        .map((other) => other.dataset.zone),
    };
  });
})()`;

describe("zones in the Iso view", () => {
  it.live(
    "draws a zone with its title for every group in the last chapter",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { errors, page } = yield* reviewPage;

          yield* goToLast(page);

          const zonesAtLast = yield* drawnZones(page);
          assert.deepStrictEqual(zonesAtLast, ["loop", "outside", "people"]);

          const titles = yield* Effect.promise(() =>
            page.locator("[data-zone] [data-zone-title]").allTextContents()
          );

          assert.deepStrictEqual(titles, ["People", "The loop", "Outside"]);
          assert.deepStrictEqual(errors, []);
        })
      )
  );

  it.live(
    "shows each title in capitals in both views, keeping its text as written",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const { page } = yield* reviewPage;

          yield* goToLast(page);

          const casing = Effect.promise(() =>
            page.evaluate<ReadonlyArray<ReadonlyArray<string>>>(titleCasing)
          );

          const shown = [
            ["People", "uppercase"],
            ["The loop", "uppercase"],
            ["Outside", "uppercase"],
          ];

          const inIso = yield* casing;
          assert.deepStrictEqual(inIso, shown);

          yield* showView(page, "plan");
          yield* waitFor(page, "[data-zone] rect[data-zone-plate]");

          const inPlan = yield* casing;
          assert.deepStrictEqual(inPlan, shown);
        })
      )
  );

  it.live("puts each title inside its own zone, clear of other zones", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { page } = yield* reviewPage;

        yield* goToLast(page);

        const reports = yield* Effect.promise(() =>
          page.evaluate<ReadonlyArray<TitleReport>>(titleReports)
        );

        assert.lengthOf(reports, 3);
        assert.deepStrictEqual(
          reports,
          Arr.map(reports, ({ zone }) => ({
            insideOwn: true,
            overOtherZones: [],
            zone,
          }))
        );
      })
    )
  );

  it.live("draws only the zones of groups revealed so far", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { page } = yield* reviewPage;

        const zonesAtFirst = yield* drawnZones(page);
        assert.deepStrictEqual(zonesAtFirst, ["loop", "people"]);
      })
    )
  );

  it.live("paints zones under hops and structures", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const { page } = yield* reviewPage;

        yield* goToLast(page);

        const spots = yield* Effect.promise(() =>
          page.evaluate<ReadonlyArray<Spot>>(stacksOverZones)
        );

        assert.isAbove(spots.length, 6);
        assert.deepStrictEqual(
          Arr.filter(spots, ({ onTop }) => !onTop),
          []
        );
      })
    )
  );
});
