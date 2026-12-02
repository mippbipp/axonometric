import { assert, describe, it } from "@effect/vitest";
import {
  Array as Arr,
  Effect,
  Option,
  Order,
  Record as Rec,
  String as Str,
} from "effect";

import { routeHops, zonesOf } from "../src/index.ts";
import type {
  Hop,
  HopRoute,
  Layout,
  MapData,
  Placement,
  Structure,
} from "../src/index.ts";
import { routingCosts } from "../src/routing.ts";
import { layoutProblems } from "./layout-problems.ts";
import {
  edgeOf,
  facingEdges,
  legsOf,
  onEdge,
  stepsOf,
} from "./route-geometry.ts";
import type { Leg } from "./route-geometry.ts";

const structure = (id: string): Structure => ({
  code: "S",
  group: "main",
  howItsBuilt: "Built.",
  id,
  name: id,
  oneLiner: "One line.",
  shape: "box",
  status: "live",
  whatItDoes: "Does.",
});

const hop = (from: string, to: string, id = `${from}-${to}`): Hop => ({
  from,
  id,
  label: "calls",
  to,
});

const at = (x: number, y: number): Placement => ({ d: 2, w: 2, x, y });

const sized = (x: number, y: number, size: { d: number; w: number }) => ({
  x,
  y,
  ...size,
});

interface RoutedMap {
  readonly data: MapData;
  readonly layout: Layout;
}

const mapOf = (
  placements: Readonly<Record<string, Placement>>,
  hops: ReadonlyArray<Hop>,
  routes: NonNullable<Layout["routes"]> = {}
): RoutedMap => ({
  data: {
    chapters: [],
    flows: [],
    format: 1,
    groups: [{ id: "main", title: "Main" }],
    hops,
    overview: { summary: "A map.", title: "Map" },
    revision: 0,
    structures: Arr.map(Rec.keys(placements), structure),
  },
  layout: {
    format: 1,
    revision: 0,
    routes,
    structures: placements,
  },
});

const routeOf = (
  routes: Readonly<Record<string, HopRoute>>,
  id: string
): HopRoute => {
  const route = routes[id];

  assert.isDefined(route, `${id} has no route`);

  return route;
};

const legCrosses = ({ end, start }: Leg, box: Placement) => {
  const left = Math.min(start.x, end.x);
  const right = Math.max(start.x, end.x);
  const top = Math.min(start.y, end.y);
  const bottom = Math.max(start.y, end.y);

  return start.y === end.y
    ? start.y > box.y &&
        start.y < box.y + box.d &&
        left < box.x + box.w &&
        right > box.x
    : start.x > box.x &&
        start.x < box.x + box.w &&
        top < box.y + box.d &&
        bottom > box.y;
};

const blocked = mapOf({ a: at(0, 0), b: at(8, 0), m: at(4, 0) }, [
  hop("a", "b"),
]);

describe("routing", () => {
  it.effect(
    "runs along a zone's outline only when nothing else gets through",
    () =>
      Effect.sync(() => {
        const base = mapOf(
          {
            a: sized(0, 0, { d: 1, w: 1 }),
            b: sized(16, 0, { d: 1, w: 1 }),
            w0: sized(8, -2, { d: 2.5, w: 1.5 }),
            w1: sized(9, 2.5, { d: 3.5, w: 3 }),
            w2: sized(9.5, -4, { d: 4.5, w: 2 }),
          },
          [hop("a", "b")]
        );

        const data: MapData = {
          ...base.data,
          groups: [
            ...base.data.groups,
            { id: "g0", title: "G0" },
            { id: "g1", title: "G1" },
            { id: "g2", title: "G2" },
          ],
          structures: Arr.map(base.data.structures, (item) =>
            item.id === "a" || item.id === "b"
              ? item
              : { ...item, group: `g${Str.slice(1)(item.id)}` }
          ),
        };

        const route = routeOf(routeHops(data, base.layout), "a-b");

        const outlines = Arr.flatMap(
          zonesOf({ data, layout: base.layout }),
          ({ box }) => [
            ...Arr.flatMap(Arr.range(0, box.w * 2 - 1), (index) =>
              Arr.map([box.y, box.y + box.d], (y) => {
                const x = box.x + index / 2;

                return `${x},${y}-${x + 0.5},${y}`;
              })
            ),
            ...Arr.flatMap(Arr.range(0, box.d * 2 - 1), (index) =>
              Arr.map([box.x, box.x + box.w], (x) => {
                const y = box.y + index / 2;

                return `${x},${y}-${x},${y + 0.5}`;
              })
            ),
          ]
        );

        assert.deepStrictEqual(
          Arr.intersection(stepsOf(route.points), outlines),
          []
        );
      })
  );

  it.effect("goes around a footprint in the way", () =>
    Effect.sync(() => {
      const route = routeOf(routeHops(blocked.data, blocked.layout), "a-b");

      for (const leg of legsOf(route.points)) {
        assert.isFalse(legCrosses(leg, at(4, 0)), "runs under m");
      }

      assert.deepStrictEqual(route.crosses, []);
    })
  );

  it.effect("starts and ends on the footprints' edges", () =>
    Effect.sync(() => {
      const route = routeOf(routeHops(blocked.data, blocked.layout), "a-b");
      const [first] = route.points;
      const last = route.points.at(-1);

      assert.isDefined(first);
      assert.isDefined(last);
      assert.isTrue(onEdge(first, at(0, 0)), "doesn't start on a's edge");
      assert.isTrue(onEdge(last, at(8, 0)), "doesn't end on b's edge");
    })
  );

  it.effect("runs every leg along x or y, on half units", () =>
    Effect.sync(() => {
      const { data, layout } = mapOf(
        { a: at(0, 0), b: at(7.5, 5.5), c: at(-6, 9) },
        [hop("a", "b"), hop("b", "c"), hop("c", "a")]
      );

      for (const route of Rec.values(routeHops(data, layout))) {
        for (const { end, start } of legsOf(route.points)) {
          assert.isTrue(start.x === end.x || start.y === end.y, "diagonal leg");
        }

        for (const point of route.points) {
          assert.isTrue(Number.isInteger(point.x * 2), "off the half grid");
          assert.isTrue(Number.isInteger(point.y * 2), "off the half grid");
        }
      }
    })
  );

  it.effect(
    "runs hops between the same pair side by side, in either direction",
    () =>
      Effect.sync(() => {
        const { data, layout } = mapOf({ a: at(0, 0), b: at(6, 3) }, [
          hop("a", "b", "request"),
          hop("b", "a", "reply"),
          hop("a", "b", "again"),
        ]);

        const routes = routeHops(data, layout);
        const request = stepsOf(routeOf(routes, "request").points);
        const reply = stepsOf(routeOf(routes, "reply").points);
        const again = stepsOf(routeOf(routes, "again").points);

        assert.deepStrictEqual(Arr.intersection(request, reply), []);
        assert.deepStrictEqual(Arr.intersection(request, again), []);
        assert.deepStrictEqual(Arr.intersection(reply, again), []);
      })
  );

  it.effect(
    "bends at least once between structures apart along both axes",
    () =>
      Effect.sync(() => {
        const { data, layout } = mapOf(
          { a: at(0, 0), b: at(6, 4), c: at(-5, 7), d: at(4, -6) },
          [hop("a", "b"), hop("b", "c"), hop("a", "c"), hop("d", "a")]
        );

        for (const [id, route] of Rec.toEntries(routeHops(data, layout))) {
          assert.isAtLeast(route.points.length, 3, `${id} has no bend`);
        }
      })
  );

  it.effect("leaves and enters by the edges facing the other end", () =>
    Effect.sync(() => {
      const placements = {
        a: at(0, 0),
        b: at(6, 5),
        c: at(-6, 6),
        d: at(7, 0),
      };

      const { data, layout } = mapOf(placements, [
        hop("a", "b"),
        hop("c", "a"),
        hop("a", "d"),
      ]);

      const routes = routeHops(data, layout);

      for (const { from, id, to } of data.hops) {
        const route = routeOf(routes, id);
        const source = layout.structures[from];
        const target = layout.structures[to];
        const [first] = route.points;
        const last = route.points.at(-1);

        assert.isDefined(source);
        assert.isDefined(target);
        assert.isDefined(first);
        assert.isDefined(last);
        assert.isTrue(
          facingEdges(source, target)[edgeOf(first, route.points[1] ?? first)],
          `${id} leaves by an edge facing away`
        );
        assert.isTrue(
          facingEdges(target, source)[
            edgeOf(last, route.points.at(-2) ?? last)
          ],
          `${id} enters by an edge facing away`
        );
      }
    })
  );

  it.effect("keeps each route within its cap when nothing blocks it", () =>
    Effect.sync(() => {
      const { data, layout } = mapOf(
        { a: at(0, 0), b: at(9, 7), c: at(-4, 12), d: at(12, -3) },
        [hop("a", "b"), hop("b", "c"), hop("c", "d"), hop("d", "a")]
      );

      for (const [id, route] of Rec.toEntries(routeHops(data, layout))) {
        const [first] = route.points;
        const last = route.points.at(-1);

        assert.isDefined(first);
        assert.isDefined(last);

        const distance =
          Math.abs(last.x - first.x) + Math.abs(last.y - first.y);

        const length = Arr.reduce(
          legsOf(route.points),
          0,
          (sum, leg) =>
            sum +
            Math.abs(leg.end.x - leg.start.x) +
            Math.abs(leg.end.y - leg.start.y)
        );

        assert.isAtMost(length, 1.5 * distance + 1, `${id} is too long`);
        assert.isFalse(route.tooLong);
      }
    })
  );

  it.effect("keeps out of other groups' zones when it can", () =>
    Effect.sync(() => {
      const base = mapOf({ a: at(0, 0), b: at(8, 0), z: at(4, 0) }, [
        hop("a", "b"),
      ]);

      const data: MapData = {
        ...base.data,
        groups: [...base.data.groups, { id: "other", title: "Other" }],
        structures: Arr.map(base.data.structures, (item) =>
          item.id === "z" ? { ...item, group: "other" } : item
        ),
      };

      const route = routeOf(routeHops(data, base.layout), "a-b");
      const zone = { d: 4, w: 4, x: 3, y: -1 };

      for (const leg of legsOf(route.points)) {
        assert.isFalse(legCrosses(leg, zone), "runs through z's zone");
      }
    })
  );

  it.effect(
    "gives the same routes for the same layout, whatever order layout.json lists it in",
    () =>
      Effect.sync(() => {
        const { data, layout } = mapOf(
          { a: at(0, 0), b: at(8, 0), c: at(4, 5), m: at(4, 0) },
          [hop("a", "b"), hop("b", "a"), hop("c", "a"), hop("b", "c")]
        );

        const reversed: Layout = {
          ...layout,
          structures: Rec.fromEntries(
            Arr.reverse(Rec.toEntries(layout.structures))
          ),
        };

        assert.deepStrictEqual(
          routeHops(data, reversed),
          routeHops(data, layout)
        );
      })
  );

  it.effect("follows a route override", () =>
    Effect.sync(() => {
      const override = [
        { x: 2, y: 1 },
        { x: 3, y: 1 },
        { x: 3, y: -2 },
        { x: 9, y: -2 },
        { x: 9, y: 0 },
      ];

      const { data, layout } = mapOf(
        { a: at(0, 0), b: at(8, 0), m: at(4, 0) },
        [hop("a", "b")],
        { "a-b": override }
      );

      const route = routeOf(routeHops(data, layout), "a-b");

      assert.deepStrictEqual(route.points, override);
      assert.isTrue(route.overridden);
      assert.deepStrictEqual(route.crosses, []);
    })
  );

  it.effect("names the structures an override runs under", () =>
    Effect.sync(() => {
      const { data, layout } = mapOf(
        { a: at(0, 0), b: at(8, 0), m: at(4, 0) },
        [hop("a", "b")],
        {
          "a-b": [
            { x: 2, y: 1 },
            { x: 8, y: 1 },
          ],
        }
      );

      assert.deepStrictEqual(routeOf(routeHops(data, layout), "a-b").crosses, [
        "m",
      ]);
    })
  );

  it.effect(
    "runs under as few structures as it can when there's no clear route",
    () =>
      Effect.sync(() => {
        const { data, layout } = mapOf(
          {
            e: sized(4.5, 1.5, { d: 3, w: 2 }),
            n: sized(1.5, -0.5, { d: 2, w: 3 }),
            s: at(-6, 2),
            south: sized(1.5, 4.5, { d: 2, w: 3 }),
            t: at(2, 2),
            w: sized(-0.5, 1.5, { d: 3, w: 2 }),
          },
          [hop("s", "t")]
        );

        const { crosses } = routeOf(routeHops(data, layout), "s-t");

        assert.lengthOf(crosses, 1);
        assert.include(["n", "w", "e", "south"], crosses[0]);
      })
  );
});

describe("route checks", () => {
  it.effect(
    "warns about a clash in Plan view even when the Iso view has the same one",
    () =>
      Effect.sync(() => {
        const { data, layout } = mapOf(
          { a: at(0, 0), b: at(8, 0), m: at(4, 0) },
          [hop("a", "b", "h")],
          {
            h: [
              { x: 2, y: 0.5 },
              { x: 3.5, y: 0.5 },
              { x: 3.5, y: 0 },
              { x: 4, y: 0 },
              { x: 4, y: -0.5 },
              { x: 7, y: -0.5 },
              { x: 7, y: 0.5 },
              { x: 8, y: 0.5 },
            ],
          }
        );

        assert.deepStrictEqual(
          Arr.map(layoutProblems(data, layout), ({ message }) => message),
          [
            'the route of hop "h" is drawn over the box of "m". Move the structures apart, so the drawing has room.',
            'the route of hop "h" is drawn over the box of "m" in Plan view. Move the structures apart, so the drawing has room.',
          ]
        );
      })
  );

  it.effect("warns about a hop that can't avoid a box, naming it", () =>
    Effect.sync(() => {
      const { data, layout } = mapOf(
        {
          e: sized(4.5, 1.5, { d: 3, w: 2 }),
          n: sized(1.5, -0.5, { d: 2, w: 3 }),
          s: at(-6, 2),
          south: sized(1.5, 4.5, { d: 2, w: 3 }),
          t: at(2, 2),
          w: sized(-0.5, 1.5, { d: 3, w: 2 }),
        },
        [hop("s", "t")]
      );

      const warnings = Arr.filter(layoutProblems(data, layout), ({ message }) =>
        Str.includes("runs under")(message)
      );

      assert.lengthOf(warnings, 1);
      assert.strictEqual(warnings[0]?.file, "layout.json");
      assert.strictEqual(warnings[0]?.path, 'routes["s-t"]');
      assert.match(
        warnings[0]?.message ?? "",
        /^hop "s-t" from "s" to "t" runs under "(?:n|w|e|south)": no clear route goes around it\. Move the structures apart to open a gap, or write a route override\.$/u
      );
    })
  );

  it.effect("gives an override that runs through a box the same warning", () =>
    Effect.sync(() => {
      const { data, layout } = mapOf(
        { a: at(0, 0), b: at(8, 0), m: at(4, 0) },
        [hop("a", "b")],
        {
          "a-b": [
            { x: 2, y: 1 },
            { x: 8, y: 1 },
          ],
        }
      );

      assert.deepStrictEqual(
        Arr.map(layoutProblems(data, layout), ({ file, message, path }) => ({
          file,
          message,
          path,
        })),
        [
          {
            file: "layout.json",
            message:
              'hop "a-b" from "a" to "b" runs under "m": its route override passes through that box. Change the override\'s points so it goes around, or delete it so the hop routes itself.',
            path: 'routes["a-b"]',
          },
        ]
      );
    })
  );

  it.effect("warns when two overrides run along the same segment", () =>
    Effect.sync(() => {
      const along = [
        { x: 2, y: 1 },
        { x: 4, y: 1 },
      ];

      const { data, layout } = mapOf(
        { a: at(0, 0), b: at(4, 0) },
        [hop("a", "b", "there"), hop("b", "a", "back")],
        {
          back: [
            { x: 4, y: 1 },
            { x: 3, y: 1 },
            { x: 3, y: 1.5 },
            { x: 2, y: 1.5 },
          ],
          there: along,
        }
      );

      assert.deepStrictEqual(
        Arr.map(
          layoutProblems(data, layout),
          ({ message, path, severity }) => ({
            message,
            path,
            severity,
          })
        ),
        [
          {
            message:
              'hop "there"\'s route override runs along the same segment as hop "back", so the two read as one line. Move the override\'s points off the other route.',
            path: "routes.there",
            severity: "warning",
          },
        ]
      );
    })
  );

  it.effect("is quiet when overrides for the same pair run side by side", () =>
    Effect.sync(() => {
      const { data, layout } = mapOf(
        { a: at(0, 0), b: at(4, 0) },
        [hop("a", "b", "there"), hop("b", "a", "back")],
        {
          back: [
            { x: 4, y: 1.5 },
            { x: 2, y: 1.5 },
          ],
          there: [
            { x: 2, y: 0.5 },
            { x: 4, y: 0.5 },
          ],
        }
      );

      assert.deepStrictEqual(layoutProblems(data, layout), []);
    })
  );

  it.effect("rejects an override whose end is off its structure", () =>
    Effect.sync(() => {
      const { data, layout } = mapOf(
        { a: at(0, 0), b: at(8, 0) },
        [hop("a", "b")],
        {
          "a-b": [
            { x: 2, y: 1 },
            { x: 6, y: 1 },
          ],
        }
      );

      const errors = Arr.filter(
        layoutProblems(data, layout),
        ({ severity }) => severity === "error"
      );

      assert.deepStrictEqual(
        Arr.map(errors, ({ message, path }) => ({ message, path })),
        [
          {
            message:
              'hop "a-b"\'s route override ends at (6, 1), which isn\'t on the edge of "b" at x 8–10, y 0–2. Move its last point onto that footprint\'s edge.',
            path: 'routes["a-b"]',
          },
        ]
      );
    })
  );

  it.effect("tells a long override to shorten itself, not to write one", () =>
    Effect.sync(() => {
      const { data, layout } = mapOf(
        { a: at(0, 0), b: at(4, 0) },
        [hop("a", "b")],
        {
          "a-b": [
            { x: 2, y: 1 },
            { x: 2.5, y: 1 },
            { x: 2.5, y: 8 },
            { x: 3.5, y: 8 },
            { x: 3.5, y: 1 },
            { x: 4, y: 1 },
          ],
        }
      );

      const long = Option.getOrUndefined(
        Arr.findFirst(layoutProblems(data, layout), ({ message }) =>
          Str.includes("long way round")(message)
        )
      );

      assert.isDefined(long);
      assert.include(long.message, "Shorten the route override's points");
      assert.notInclude(long.message, "write a route override");
    })
  );

  it.effect("warns about an override for a hop that no longer exists", () =>
    Effect.sync(() => {
      const { data, layout } = mapOf({ a: at(0, 0), b: at(4, 0) }, [], {
        gone: [
          { x: 2, y: 1 },
          { x: 4, y: 1 },
        ],
      });

      assert.deepStrictEqual(
        Arr.map(layoutProblems(data, layout), ({ message, path }) => ({
          message,
          path,
        })),
        [
          {
            message:
              'no hop in data.mjs has the id "gone". build removes this route override.',
            path: "routes.gone",
          },
        ]
      );
    })
  );

  it.effect("is quiet when every route is clear", () =>
    Effect.sync(() => {
      assert.deepStrictEqual(layoutProblems(blocked.data, blocked.layout), []);
    })
  );
});

describe("routing costs", () => {
  it("keep the order the router's choices rely on", () => {
    const {
      bendCost,
      bendStrayCost,
      crossCost,
      edgeCosts,
      tagCost,
      zoneLineCost,
      ...rest
    } = routingCosts;

    const { facingAside, facingAway, facingBack, full, hidden } = edgeCosts;

    const facing = Arr.sort(
      [facingAside, facingBack, facingAway, full],
      Order.Number
    );

    const gaps = Arr.map(
      Arr.zip(facing, Arr.drop(facing, 1)),
      ([low, high]) => high - low
    );

    const smallestGap = Math.min(...gaps);

    const perStep = [
      rest.backEndCost,
      rest.bendLineCost,
      rest.offCentreCost,
      rest.pairPointCost,
      rest.sharedStepCost,
      rest.siblingCrossCost,
      rest.stepCost,
      rest.strangerStepCost,
      rest.zoneStepCost,
    ];

    const others = [
      ...Rec.values(rest),
      ...Rec.values(edgeCosts),
      bendCost,
      bendStrayCost,
      tagCost,
      zoneLineCost,
    ];

    assert.isBelow(bendStrayCost, bendCost);
    assert.isAbove(facingAway, 2 * bendCost);
    assert.isAbove(full, facingAway + facingBack);
    assert.isBelow(hidden, smallestGap);
    assert.isBelow(tagCost, crossCost);

    for (const other of others) {
      assert.isBelow(other, crossCost);
    }

    assert.isBelow(
      Arr.reduce(others, 0, (sum, cost) => sum + cost),
      crossCost
    );

    const largestStepBelowZoneLine = Math.max(...perStep);

    assert.isAbove(zoneLineCost, 2 * bendCost + largestStepBelowZoneLine);
  });
});
