import { LayoutFile, MapProblem, Proposals } from "@axonometric/contracts";
import type { StructureMove } from "@axonometric/contracts";
import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Order,
  Schema,
  String as Str,
} from "effect";
import type { Page } from "playwright";

import {
  assertAttribute,
  assertCount,
  attributeOf,
  cameraOf,
  count,
  goToChapter,
  literal,
  openUrl,
  press,
  showView,
  unitOnScreen,
  waitFor,
  waitForAllWarnings,
  waitGone,
} from "./browser.ts";
import type { View } from "./browser.ts";
import { fullMap } from "./fixtures.ts";
import {
  makeHome,
  openReviewMap,
  proposalsIn,
  runCli,
  startServe,
  waitForRevision,
  mapKeys,
  mapIn,
  homeAt,
} from "./harness.ts";

const decodeLayout = Schema.decodeUnknownEffect(LayoutFile);

interface Point {
  readonly x: number;
  readonly y: number;
}

const servedReview = Effect.gen(function* () {
  const opened = yield* openReviewMap({});

  yield* goToChapter(opened.page, "c-all");

  return opened;
});

const middleOf = Effect.fnUntraced(function* (page: Page, selector: string) {
  const box = yield* Effect.promise(() =>
    page.locator(selector).first().boundingBox()
  );

  assert.isNotNull(box, `${selector} isn't on screen`);

  return box === null
    ? { x: 0, y: 0 }
    : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
});

const pressAndMove = Effect.fnUntraced(function* (
  page: Page,
  from: Point,
  by: Point
) {
  yield* Effect.promise(() => page.mouse.move(from.x, from.y));
  yield* Effect.promise(() => page.mouse.down());
  yield* Effect.promise(() =>
    page.mouse.move(from.x + by.x, from.y + by.y, { steps: 12 })
  );
});

const dragBy = (page: Page, from: Point, by: Point) =>
  pressAndMove(page, from, by).pipe(
    Effect.andThen(Effect.promise(() => page.mouse.up()))
  );

const screenDelta = (view: View, unit: number, ground: Point): Point =>
  view === "plan"
    ? { x: ground.x * unit, y: ground.y * unit }
    : {
        x: ((ground.x - ground.y) * unit * 36) / Math.hypot(36, 18),
        y: ((ground.x + ground.y) * unit * 18) / Math.hypot(36, 18),
      };

const segmentsOf = (page: Page, hop: string) =>
  Effect.promise(() =>
    page.evaluate<ReadonlyArray<{ axis: string; segment: number }>>(
      `[...document.querySelectorAll(${literal(`[data-route-segment][data-hop-id="${hop}"]`)})].map((line) => ({ segment: Number(line.getAttribute("data-segment")), axis: line.getAttribute("data-axis") }))`
    )
  );

const drawnRoute = Effect.fnUntraced(function* (
  page: Page,
  hop: string,
  view: View
) {
  const text = yield* attributeOf(page, `[data-hop="${hop}"]`, "data-route");

  return Arr.map(Str.split(text ?? "", " "), (pair) => {
    const [sx, sy] = Arr.map(Str.split(pair, ","), Number);

    if (view === "plan") {
      return { x: (sx ?? 0) / 60, y: (sy ?? 0) / 60 };
    }

    const across = (sx ?? 0) / 36;
    const down = (sy ?? 0) / 18;

    return {
      x: Math.round(((across + down) / 2) * 1000) / 1000,
      y: Math.round(((down - across) / 2) * 1000) / 1000,
    };
  });
});

const segmentSelector = (hop: string, segment: number) =>
  `[data-route-segment][data-hop-id="${hop}"][data-segment="${segment}"]`;

const warningsOf = (page: Page) =>
  Effect.promise(() =>
    page.evaluate<
      ReadonlyArray<{ isNew: boolean; message: string; where: string }>
    >(
      `[...document.querySelectorAll("[data-drag-warning]")].map((item) => ({ message: item.querySelector("[data-warning-message]").textContent, where: item.querySelector("[data-warning-where]").textContent, isNew: item.getAttribute("data-warning-new") === "true" }))`
    )
  );

const CheckWarnings = Schema.Struct({ warnings: Schema.Array(MapProblem) });

const decodeReport = Schema.decodeEffect(Schema.fromJsonString(CheckWarnings));

const placed = (item: { message: string; where: string }) =>
  `${item.where}|${item.message}`;

const asShown = (shown: ReadonlyArray<{ message: string; where: string }>) =>
  Arr.sort(Arr.map(shown, placed), Order.String);

const overlappingTexts = (page: Page) =>
  Effect.promise(() =>
    page.evaluate<ReadonlyArray<string>>(`(() => {
      const visible = (element) => {
        const style = getComputedStyle(element);

        return style.visibility !== "hidden" && style.display !== "none";
      };

      const texts = [
        ...[...document.querySelectorAll("[data-name-tag]")].map((tag) => ({
          name: "tag:" + tag.getAttribute("data-name-tag"),
          element: tag.querySelector("text"),
        })),
        ...[...document.querySelectorAll("[data-hop-label]")].map((label) => ({
          name: "label:" + label.getAttribute("data-hop-label"),
          element: label,
        })),
        ...[...document.querySelectorAll("[data-zone-title]")].map((title) => ({
          name: "title:" + title.closest("[data-zone]").getAttribute("data-zone"),
          element: title,
        })),
      ]
        .filter(({ element }) => element !== null && visible(element))
        .map(({ name, element }) => ({ name, box: element.getBoundingClientRect() }));

      const found = [];

      texts.forEach((a, index) => {
        texts.slice(index + 1).forEach((b) => {
          if (
            a.box.left < b.box.right &&
            b.box.left < a.box.right &&
            a.box.top < b.box.bottom &&
            b.box.top < a.box.bottom
          ) {
            found.push(a.name + " over " + b.name);
          }
        });
      });

      return found;
    })()`)
  );

const reroutesIn = (proposals: Proposals) =>
  Arr.filter(proposals.layout, (change) => change.kind === "reroute");

describe("rerouting a hop by dragging a segment", () => {
  for (const view of ["plan", "iso"] as const) {
    it.live(
      `drags the h-store segment in ${view} view, snapped to half units, and both views then draw the new route`,
      () =>
        Effect.gen(function* () {
          const { errors, home, page } = yield* servedReview;

          yield* showView(page, view);

          const unit = yield* unitOnScreen(page, view);
          const segments = yield* segmentsOf(page, "h-store");

          assert.deepStrictEqual(segments, [{ axis: "y", segment: 0 }]);

          const from = yield* middleOf(page, segmentSelector("h-store", 0));

          yield* dragBy(page, from, screenDelta(view, unit, { x: 1.2, y: 0 }));

          const saved = yield* waitForRevision(home, 1);
          const [change] = reroutesIn(saved);

          assert.strictEqual(saved.layout.length, 1);
          assert.strictEqual(change?.kind, "reroute");
          assert.deepStrictEqual(change?.target, {
            id: "h-store",
            kind: "hop",
          });

          const points = change?.points ?? [];

          assert.isAbove(points.length, 1);
          assert.isTrue(
            Arr.every(
              points,
              ({ x, y }) => Number.isInteger(x * 2) && Number.isInteger(y * 2)
            )
          );
          assert.strictEqual(points[0]?.y, 2);
          assert.strictEqual(points.at(-1)?.y, 6);
          assert.strictEqual(points[0]?.x, points.at(-1)?.x);
          assert.isTrue(
            Arr.some(
              points,
              ({ x }) => x === 10 || x === (points[0]?.x ?? 0) + 1
            )
          );

          yield* waitFor(page, '[data-hop-pending="h-store"]');

          const other = view === "plan" ? "iso" : "plan";
          const inThisView = yield* drawnRoute(page, "h-store", view);

          yield* showView(page, other);
          yield* waitFor(page, '[data-hop-pending="h-store"]');

          const inOther = yield* drawnRoute(page, "h-store", other);

          assert.deepStrictEqual(inThisView, points);
          assert.deepStrictEqual(inOther, points);
          assert.deepStrictEqual(errors, []);
        }),
      90_000
    );
  }

  it.live(
    "shows a cursor for each segment's drag axis, and takes a press just off the line",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        for (const view of ["plan", "iso"] as const) {
          yield* showView(page, view);

          const cursors = yield* Effect.promise(() =>
            page.evaluate<ReadonlyArray<{ axis: string; cursor: string }>>(
              `[...document.querySelectorAll('[data-route-segment][data-hop-id="h-store"]')].map((line) => ({ cursor: getComputedStyle(line).cursor, axis: line.getAttribute("data-axis") }))`
            )
          );

          assert.deepStrictEqual(
            cursors,
            [
              {
                axis: "y",
                cursor: view === "plan" ? "ew-resize" : "nwse-resize",
              },
            ],
            view
          );
        }

        yield* showView(page, "plan");

        const middle = yield* middleOf(page, segmentSelector("h-store", 0));
        const unit = yield* unitOnScreen(page, "plan");

        const scaleText = yield* attributeOf(
          page,
          "svg[data-scale]",
          "data-scale"
        );

        const scale = Number(scaleText);

        yield* pressAndMove(
          page,
          { x: middle.x + 3.5 * scale, y: middle.y },
          screenDelta("plan", unit, { x: 1, y: 0 })
        );
        yield* waitFor(page, '[data-route-preview="h-store"]');
        yield* Effect.promise(() => page.mouse.up());
        yield* waitForRevision(home, 1);
      }),
    60_000
  );

  it.live(
    "accepting a reroute clears its pending look, and 'Reset route' in the Pending tab then adds a reset as a pending change",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* showView(page, "plan");

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, segmentSelector("h-store", 0));

        yield* dragBy(page, from, screenDelta("plan", unit, { x: 1, y: 0 }));
        yield* waitForRevision(home, 1);
        yield* waitFor(page, '[data-hop-pending="h-store"]');

        yield* Effect.promise(() =>
          page.locator('[role="tab"][data-tab="pending"]').click()
        );
        yield* waitFor(page, '[data-pending-change="reroute"]');
        yield* Effect.promise(() =>
          page.getByRole("button", { name: /^Accept the reroute of/u }).click()
        );
        yield* waitFor(page, '[data-saved-revision="1"]');

        assert.deepStrictEqual((yield* waitForRevision(home, 2)).layout, []);
        yield* waitGone(page, "[data-hop-pending]");
        yield* waitFor(page, '[data-route-override="h-store"]');

        const checked = yield* runCli(home, ["check", home]);

        assert.strictEqual(checked.exitCode, 0, checked.stdout);

        yield* Effect.promise(() =>
          page.locator('[data-reset-route="h-store"]').click()
        );

        const saved = yield* waitForRevision(home, 3);

        assert.deepStrictEqual(
          Arr.map(reroutesIn(saved), ({ points }) => points),
          [null]
        );
        yield* waitFor(page, '[data-pending-change="reroute"]');
        assert.include(
          (yield* Effect.promise(() =>
            page.locator('[data-pending-change="reroute"]').textContent()
          )) ?? "",
          "reset to automatic routing"
        );
      }),
    90_000
  );

  it.live(
    "'Reset route' in the hop's panel lists the same action, and discarding the reset restores the override",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* showView(page, "plan");

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, segmentSelector("h-store", 0));

        yield* dragBy(page, from, screenDelta("plan", unit, { x: 1, y: 0 }));
        yield* waitForRevision(home, 1);

        const long = yield* middleOf(page, segmentSelector("h-store", 2));

        yield* Effect.promise(() => page.mouse.click(long.x, long.y));
        yield* waitFor(page, '[data-hop-panel="h-store"]');
        yield* Effect.promise(() =>
          page.locator('[data-hop-panel="h-store"] [data-reset-route]').click()
        );

        const saved = yield* waitForRevision(home, 2);

        assert.deepStrictEqual(saved.layout, []);
        yield* waitGone(page, '[data-hop-pending="h-store"]');
      }),
    90_000
  );

  for (const view of ["plan", "iso"] as const) {
    it.live(
      `Escape mid-drag in ${view} view drops the preview and saves nothing`,
      () =>
        Effect.gen(function* () {
          const { errors, home, page } = yield* servedReview;

          yield* showView(page, view);

          const unit = yield* unitOnScreen(page, view);
          const by = screenDelta(view, unit, { x: 1, y: 0 });
          const from = yield* middleOf(page, segmentSelector("h-store", 0));

          yield* pressAndMove(page, from, by);
          yield* waitFor(page, '[data-route-preview="h-store"]');
          yield* press(page, "Escape");
          yield* waitGone(page, "[data-route-preview]");
          yield* waitGone(page, "[data-dragging-route]");
          yield* Effect.promise(() => page.mouse.up());
          yield* assertCount(page, "[data-hop-pending]", 0);

          const value = yield* middleOf(page, segmentSelector("h-store", 0));
          yield* dragBy(page, value, by);

          const saved = yield* waitForRevision(home, 1);

          assert.strictEqual(saved.layout.length, 1);
          yield* waitFor(page, '[data-hop-pending="h-store"]');
          assert.deepStrictEqual(errors, []);
        }),
      90_000
    );

    it.live(
      `a segment drag in ${view} view does not pan the camera`,
      () =>
        Effect.gen(function* () {
          const { home, page } = yield* servedReview;

          yield* showView(page, view);

          const unit = yield* unitOnScreen(page, view);
          const before = yield* cameraOf(page);
          const from = yield* middleOf(page, segmentSelector("h-store", 0));

          yield* dragBy(page, from, screenDelta(view, unit, { x: 1, y: 0 }));
          yield* waitForRevision(home, 1);

          const value = yield* cameraOf(page);
          assert.deepStrictEqual(value, before);
        }),
      90_000
    );
  }

  it.live(
    "one undo takes a segment drag back, and redo brings it back",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* showView(page, "plan");

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, segmentSelector("h-store", 0));

        yield* dragBy(page, from, screenDelta("plan", unit, { x: 1, y: 0 }));

        const dragged = yield* waitForRevision(home, 1);

        assert.strictEqual(dragged.layout.length, 1);

        yield* Effect.promise(() =>
          page.locator("[data-control='undo']").click()
        );
        assert.deepStrictEqual((yield* waitForRevision(home, 2)).layout, []);
        yield* waitGone(page, "[data-hop-pending]");

        yield* Effect.promise(() =>
          page.locator("[data-control='redo']").click()
        );
        assert.deepStrictEqual(
          (yield* waitForRevision(home, 3)).layout,
          dragged.layout
        );
        yield* waitFor(page, '[data-hop-pending="h-store"]');
      }),
    90_000
  );

  it.live(
    "a click on a segment lights the pinned hop and fades the rest",
    () =>
      Effect.gen(function* () {
        const { page } = yield* servedReview;

        yield* showView(page, "plan");

        const at = yield* middleOf(page, segmentSelector("h-store", 0));

        yield* Effect.promise(() => page.mouse.click(at.x, at.y));
        yield* waitFor(page, '[data-hop-panel="h-store"]');
        yield* Effect.promise(() => page.mouse.move(5, 5));
        yield* waitFor(page, '[data-hop="h-save"][data-faded="true"]');
        yield* waitFor(page, '[data-structure="engineer"][data-faded="true"]');
        yield* assertCount(
          page,
          '[data-hop="h-store"]:not([data-faded="true"]), [data-structure="server"]:not([data-faded="true"]), [data-structure="proposals"]:not([data-faded="true"])',
          3
        );
      }),
    90_000
  );

  it.live(
    "a click on a segment pins the hop and keeps it pinned, even when the pointer slips under the drag threshold",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* showView(page, "plan");

        const at = yield* middleOf(page, segmentSelector("h-store", 0));

        yield* Effect.promise(() => page.mouse.click(at.x, at.y));
        yield* waitFor(page, '[data-hop-panel="h-store"]');
        yield* Effect.sleep("300 millis");
        yield* assertCount(page, '[data-hop-panel="h-store"]', 1);

        yield* Effect.promise(() => page.mouse.move(at.x, at.y));
        yield* Effect.promise(() => page.mouse.down());
        yield* Effect.promise(() => page.mouse.move(at.x + 2, at.y));
        yield* Effect.promise(() => page.mouse.up());
        yield* Effect.sleep("300 millis");
        yield* assertCount(page, '[data-hop-panel="h-store"]', 1);
        yield* assertCount(page, "[data-hop-pending]", 0);
        const value = yield* proposalsIn(home);
        assert.isTrue(Option.isNone(value));
      }),
    90_000
  );
});

const waitingForAgent = "waiting for the agent";

describe("a reroute in the review loop", () => {
  const frozenReroute = Effect.gen(function* () {
    const opened = yield* servedReview;
    const { home, page } = opened;

    yield* showView(page, "plan");

    const unit = yield* unitOnScreen(page, "plan");
    const from = yield* middleOf(page, segmentSelector("h-store", 0));

    yield* dragBy(page, from, screenDelta("plan", unit, { x: 1, y: 0 }));
    yield* waitForRevision(home, 1);
    yield* Effect.promise(() =>
      page.locator("[data-ready-for-review]").first().click()
    );
    yield* waitFor(page, "[data-review-dialog][data-open]");
    yield* Effect.promise(() =>
      page.locator("[data-review-close]").first().click()
    );

    return opened;
  });

  it.live(
    "refuses Reset route, a new route and a discard while the reroute waits for the agent",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* frozenReroute;

        yield* waitFor(page, '[data-hop-pending="h-store"]');

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, segmentSelector("h-store", 2));

        yield* pressAndMove(
          page,
          from,
          screenDelta("plan", unit, { x: 1, y: 0 })
        );

        yield* assertAttribute(
          page,
          { name: "data-refused", selector: '[data-route-preview="h-store"]' },
          "true"
        );
        assert.include(
          (yield* Effect.promise(() =>
            page.locator("[data-route-preview] title").first().textContent()
          )) ?? "",
          "waiting for the agent"
        );
        yield* Effect.promise(() => page.mouse.up());

        yield* Effect.promise(() =>
          page.locator('[role="tab"][data-tab="pending"]').click()
        );
        yield* waitFor(page, '[data-reset-route="h-store"]');
        yield* Effect.promise(() =>
          page.locator('[data-reset-route="h-store"]').first().click()
        );
        yield* waitFor(page, "[data-discard-refused]");
        assert.include(
          (yield* Effect.promise(() =>
            page.locator("[data-discard-refused]").first().textContent()
          )) ?? "",
          "waiting for the agent"
        );

        const savedProposals = yield* proposalsIn(home);
        const saved = Option.getOrThrow(savedProposals);

        assert.deepStrictEqual(saved.layout, []);
        assert.strictEqual(saved.batches?.length, 1);
      }),
    120_000
  );

  it.live(
    "refuses a group drag that would carry a frozen route along, with the waiting message",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* frozenReroute;

        yield* waitFor(page, '[data-hop-pending="h-store"]');

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, '[data-zone-title-hit="loop"]');

        yield* pressAndMove(
          page,
          from,
          screenDelta("plan", unit, { x: 0, y: 2 })
        );
        yield* waitFor(page, "[data-drag-refusal]");

        assert.include(
          (yield* Effect.promise(() =>
            page.locator("[data-drag-refusal]").first().textContent()
          )) ?? "",
          waitingForAgent
        );

        yield* Effect.promise(() => page.mouse.up());

        const savedProposals = yield* proposalsIn(home);
        const saved = Option.getOrThrow(savedProposals);

        assert.deepStrictEqual(saved.layout, []);
      }),
    120_000
  );

  it.live(
    "once the agent commits a frozen reroute, Reset route works again",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* frozenReroute;
        const savedProposals = yield* proposalsIn(home);
        const batch = Option.getOrThrow(savedProposals).batches?.[0];
        const itemId = batch?.items[0]?.id ?? "";

        for (const args of [
          ["verdict", home, itemId, "accepted"],
          ["commit", home],
        ]) {
          const result = yield* runCli(home, args);

          assert.strictEqual(result.exitCode, 0, result.stderr);
        }

        yield* Effect.promise(() =>
          page.locator('[role="tab"][data-tab="pending"]').click()
        );

        yield* waitGone(page, '[data-review-state="frozen"]');
        yield* waitFor(page, '[data-route-override="h-store"]');
        yield* Effect.promise(() =>
          page.locator('[data-reset-route="h-store"]').first().click()
        );

        const after = yield* waitForRevision(home, 5);

        assert.deepStrictEqual(
          Arr.map(reroutesIn(after), ({ points }) => points),
          [null]
        );
      }).pipe(Effect.provide(NodeServices.layer)),
    120_000
  );
});

const loopMembers = ["page", "proposals", "pull-request", "server"];

describe("moving a group by its zone title", () => {
  for (const view of ["plan", "iso"] as const) {
    it.live(
      `drags the loop zone's title in ${view} view and moves every member as one change, snapped to half units`,
      () =>
        Effect.gen(function* () {
          const { errors, home, page } = yield* servedReview;

          yield* showView(page, view);

          const unit = yield* unitOnScreen(page, view);
          const title = '[data-zone-title-hit="loop"]';

          yield* waitFor(page, title);

          const from = yield* middleOf(page, title);

          yield* dragBy(
            page,
            from,
            screenDelta(view, unit, { x: 0.4, y: 2.2 })
          );

          const saved = yield* waitForRevision(home, 1);
          const [change] = saved.layout;

          assert.strictEqual(saved.layout.length, 1);
          assert.strictEqual(change?.kind, "move");

          const moved: ReadonlyArray<StructureMove> =
            change?.kind === "move" ? change.moves : [];

          assert.deepStrictEqual(
            Arr.sort(
              Arr.map(moved, ({ target }) => target.id),
              Order.String
            ),
            loopMembers
          );

          const byId = Order.mapInput(
            Order.String,
            ({ target }: StructureMove) => target.id
          );

          assert.deepStrictEqual(
            Arr.map(Arr.sort(moved, byId), ({ position }) => position),
            [
              { x: 4.5, y: 2 },
              { x: 8.5, y: 8 },
              { x: 12.5, y: 8 },
              { x: 8.5, y: 2 },
            ]
          );

          yield* Effect.promise(() => page.keyboard.press("Control+z"));

          const undone = yield* waitForRevision(home, 2);

          assert.deepStrictEqual(undone.layout, []);
          assert.deepStrictEqual(errors, []);
        }),
      90_000
    );
  }
});

describe("moving a group from the keyboard", () => {
  const title = '[data-zone-title-hit="loop"]';

  const focusTitle = (page: Page) =>
    Effect.promise(() => page.locator(title).focus());

  for (const view of ["plan", "iso"] as const) {
    it.live(
      `the zone title is a named button, and Alt and an arrow on it move every member half a unit as one change, in ${view} view`,
      () =>
        Effect.gen(function* () {
          const { errors, home, page } = yield* servedReview;

          yield* showView(page, view);
          yield* waitFor(page, title);

          const name = yield* attributeOf(page, title, "aria-label");

          assert.strictEqual(name, "Group The loop");
          const role = yield* attributeOf(page, title, "role");

          assert.strictEqual(role, "button");

          yield* focusTitle(page);
          yield* press(page, "Alt+ArrowRight");

          const saved = yield* waitForRevision(home, 1);
          const [change] = saved.layout;

          assert.strictEqual(saved.layout.length, 1);
          assert.strictEqual(change?.kind, "move");

          const moved: ReadonlyArray<StructureMove> =
            change?.kind === "move" ? change.moves : [];

          assert.deepStrictEqual(
            Arr.sort(
              Arr.map(moved, ({ target }) => target.id),
              Order.String
            ),
            loopMembers
          );
          assert.deepStrictEqual(
            Arr.sort(
              Arr.map(moved, ({ position }) => position.x),
              Order.Number
            ),
            [4.5, 8.5, 8.5, 12.5]
          );

          yield* press(page, "Shift+Alt+ArrowDown");

          const second = yield* waitForRevision(home, 2);
          const [, next] = second.layout;

          assert.deepStrictEqual(
            Arr.sort(
              Arr.map(
                next?.kind === "move" ? next.moves : [],
                ({ position }) => position.y
              ),
              Order.Number
            ),
            [2, 2, 8, 8]
          );

          yield* press(page, "Control+z");
          yield* waitForRevision(home, 3);
          yield* press(page, "Control+z");

          const undone = yield* waitForRevision(home, 4);

          assert.deepStrictEqual(undone.layout, []);
          assert.deepStrictEqual(errors, []);
        }),
      90_000
    );
  }

  it.live(
    "Enter on the title pins the group's panel, and Escape puts a drag back with nothing written",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* showView(page, "plan");
        yield* focusTitle(page);
        yield* press(page, "Enter");
        yield* waitFor(page, '[data-group-panel="loop"]');

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, title);

        yield* pressAndMove(
          page,
          from,
          screenDelta("plan", unit, { x: 0, y: 2 })
        );
        yield* waitFor(page, "[data-drag-outline]");
        yield* press(page, "Escape");
        yield* waitGone(page, "[data-drag-outline]");
        yield* assertCount(page, "[data-drag-shifted]", 0);
        yield* Effect.promise(() => page.mouse.up());
        yield* Effect.sleep("500 millis");

        const saved = yield* proposalsIn(home);

        assert.isTrue(Option.isNone(saved));
      }),
    90_000
  );

  it.live(
    "Escape unpins the group's panel",
    () =>
      Effect.gen(function* () {
        const { page } = yield* servedReview;

        yield* focusTitle(page);
        yield* press(page, "Enter");
        yield* waitFor(page, '[data-group-panel="loop"]');
        yield* Effect.promise(() =>
          page.evaluate("document.activeElement?.blur()")
        );
        yield* press(page, "Escape");
        yield* waitGone(page, '[data-group-panel="loop"]');
      }),
    90_000
  );

  it.live(
    "a drag in a chapter that hides some of the group still moves every member",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* goToChapter(page, "c-page");
        yield* showView(page, "plan");
        yield* waitFor(page, title);

        const shown = yield* count(
          page,
          '[data-structure="server"], [data-structure="proposals"], [data-structure="pull-request"]'
        );

        assert.strictEqual(shown, 0, "the chapter should hide three members");

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, title);

        yield* dragBy(page, from, screenDelta("plan", unit, { x: 0, y: 2 }));

        const saved = yield* waitForRevision(home, 1);
        const [change] = saved.layout;

        assert.deepStrictEqual(
          Arr.sort(
            Arr.map(
              change?.kind === "move" ? change.moves : [],
              ({ target }) => target.id
            ),
            Order.String
          ),
          loopMembers
        );
      }),
    90_000
  );

  it.live(
    "a nudge on the title moves the group, not a multi-selection beside it",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* showView(page, "plan");
        yield* Effect.promise(() =>
          page
            .locator('[data-structure="engineer"]')
            .click({ modifiers: ["Shift"] })
        );
        yield* focusTitle(page);
        yield* press(page, "Alt+ArrowDown");

        const saved = yield* waitForRevision(home, 1);
        const [change] = saved.layout;

        assert.deepStrictEqual(
          Arr.sort(
            Arr.map(
              change?.kind === "move" ? change.moves : [],
              ({ target }) => target.id
            ),
            Order.String
          ),
          loopMembers
        );
      }),
    90_000
  );
});

describe("text while dragging", () => {
  const spots = {
    group: () =>
      ({
        by: { x: 0.5, y: 2 },
        selector: '[data-zone-title-hit="loop"]',
      }) as const,
    structure: () =>
      ({
        by: { x: -1.5, y: -2 },
        selector: '[data-structure="proposals"]',
      }) as const,
  };

  for (const [what, spot] of [
    ["a group", spots.group()],
    ["a structure", spots.structure()],
  ] as const) {
    it.live(
      `no visible text lies on another while ${what} is dragged, in either view, and hop labels return after the drop`,
      () =>
        Effect.gen(function* () {
          const { home, page } = yield* servedReview;
          const before = yield* overlappingTexts(page);

          const added = Effect.map(overlappingTexts(page), (now) =>
            Arr.filter(now, (pair) => !Arr.contains(before, pair))
          );

          for (const [view, revision] of [
            ["plan", 1],
            ["iso", 3],
          ] as const) {
            if (revision > 1) {
              yield* Effect.promise(() => page.keyboard.press("Control+z"));
              yield* waitForRevision(home, revision - 1);
            }

            yield* showView(page, view);

            const unit = yield* unitOnScreen(page, view);
            const from = yield* middleOf(page, spot.selector);

            yield* pressAndMove(page, from, screenDelta(view, unit, spot.by));
            yield* Effect.sleep("300 millis");

            const addedWhileDragging = yield* added;
            assert.deepStrictEqual(addedWhileDragging, [], `${view} view`);

            const hopLabelDragHiddenCount = yield* count(
              page,
              "[data-hop-label][data-drag-hidden]"
            );

            assert.isAbove(hopLabelDragHiddenCount, 0, `${view} view`);

            yield* Effect.promise(() => page.mouse.up());
            yield* waitForRevision(home, revision);
            yield* waitGone(page, "[data-drag-hidden]");
            const addedAfterDrop = yield* added;
            assert.deepStrictEqual(addedAfterDrop, [], `${view} view, dropped`);
          }
        }),
      120_000
    );
  }

  it.live(
    "a resize hides the labels of the hops at the resized structure",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* showView(page, "plan");
        yield* Effect.promise(() =>
          page.locator('[data-structure="proposals"]').click()
        );
        yield* waitFor(page, '[data-resize-handle="se"]');

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, '[data-resize-handle="se"]');

        yield* pressAndMove(page, from, { x: unit, y: unit });
        yield* Effect.sleep("300 millis");

        const hiddenFor = yield* Effect.promise(() =>
          page.evaluate<ReadonlyArray<string>>(
            `[...document.querySelectorAll("[data-hop-label][data-drag-hidden]")].map((label) => label.getAttribute("data-hop-label"))`
          )
        );

        assert.deepStrictEqual(Arr.sort(hiddenFor, Order.String), [
          "h-pr",
          "h-store",
        ]);
        yield* Effect.promise(() => page.mouse.up());
        yield* waitForRevision(home, 1);
        yield* waitGone(page, "[data-drag-hidden]");
      })
  );
});

const drawingBoxes = (page: Page) =>
  Effect.promise(() =>
    page.evaluate<
      ReadonlyArray<{
        bottom: number;
        left: number;
        name: string;
        right: number;
        top: number;
      }>
    >(`(() => {
      const rect = (name, element) => {
        const box = element.getBoundingClientRect();

        return { name, left: box.left, top: box.top, right: box.right, bottom: box.bottom };
      };

      return [
        ...[...document.querySelectorAll("[data-structure]")].map((element) =>
          rect("structure:" + element.getAttribute("data-structure"), element)
        ),
        ...[...document.querySelectorAll("[data-name-tag] text")].map((element) =>
          rect("tag:" + element.textContent, element)
        ),
        ...[...document.querySelectorAll("[data-hop-label]")]
          .filter((element) => getComputedStyle(element).visibility !== "hidden")
          .map((element) => rect("label:" + element.getAttribute("data-hop-label"), element)),
        ...[...document.querySelectorAll("[data-zone-title]")].map((element) =>
          rect("title:" + element.textContent, element)
        ),
      ];
    })()`)
  );

const panelBox = (page: Page) =>
  Effect.promise(() =>
    page.locator("[data-drag-warnings]").first().boundingBox()
  );

describe("the warnings panel", () => {
  it.live(
    "stays inside the side panel, keeps the heading in view while a long list scrolls, and reaches its last line",
    () =>
      Effect.gen(function* () {
        const files = yield* fullMap;
        const { layoutFile } = mapKeys("review");
        const saved = yield* decodeLayout(files[layoutFile] ?? "");

        const root = yield* makeHome({
          ...files,
          [layoutFile]: yield* Schema.encodeEffect(LayoutFile)({
            ...saved,
            structures: {
              ...saved.structures,
              proposals: { d: 2, w: 2, x: 8, y: 3 },
              "pull-request": { d: 1.5, w: 2, x: 12, y: 3 },
            },
          }),
        });

        const { home } = mapIn(root, "review");
        const serve = yield* startServe(home, ["--port", "0"]);
        const { page } = yield* openUrl(serve.url);

        yield* Effect.promise(() =>
          page.setViewportSize({ height: 480, width: 1280 })
        );
        yield* Effect.promise(() =>
          page
            .locator('[data-chapter-rail] button[data-chapter="c-all"]')
            .click()
        );
        yield* showView(page, "plan");

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, segmentSelector("h-store", 0));

        yield* pressAndMove(
          page,
          from,
          screenDelta("plan", unit, { x: 0.5, y: 0 })
        );
        yield* waitForAllWarnings(page);

        const measure = () =>
          Effect.promise(() =>
            page.evaluate<{
              aside: { bottom: number; top: number };
              heading: { bottom: number; top: number };
              last: { bottom: number; top: number };
              list: {
                bottom: number;
                scrolls: boolean;
                scrollTop: number;
                top: number;
              };
              panel: { bottom: number; top: number };
            }>(`(() => {
              const box = (element) => { const b = element.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; };
              const panel = document.querySelector("[data-drag-warnings]");
              const list = panel.querySelector("[data-drag-warnings-list]");
              const items = panel.querySelectorAll("[data-drag-warning]");

              return {
                panel: box(panel),
                aside: box(document.querySelector("[data-side-panel]")),
                heading: box(panel.querySelector("[data-drag-warnings-heading]")),
                list: { ...box(list), scrolls: list.scrollHeight > list.clientHeight, scrollTop: list.scrollTop },
                last: box(items[items.length - 1]),
              };
            })()`)
          );

        const before = yield* measure();

        assert.isAtLeast(before.panel.top, before.aside.top);
        assert.isAtMost(before.panel.bottom, before.aside.bottom + 0.5);
        assert.isBelow(
          before.panel.bottom - before.panel.top,
          before.aside.bottom - before.aside.top
        );

        assert.isTrue(before.list.scrolls);
        assert.isAbove(before.last.bottom, before.list.bottom + 0.5);

        yield* Effect.promise(() =>
          page.evaluate(
            `(() => { const list = document.querySelector("[data-drag-warnings-list]"); list.scrollTop = list.scrollHeight; })()`
          )
        );

        const after = yield* measure();

        assert.isAbove(after.list.scrollTop, before.list.scrollTop);
        assert.isAtLeast(after.last.top, after.list.top - 0.5);
        assert.isAtMost(after.last.bottom, after.list.bottom + 0.5);
        assert.isAtMost(after.last.bottom, after.aside.bottom + 0.5);
        assert.deepStrictEqual(after.heading, before.heading);
        assert.isAtLeast(after.heading.top, after.panel.top);

        yield* Effect.promise(() => page.mouse.up());
      }).pipe(Effect.provide(NodeServices.layer)),
    120_000
  );
});

const labelGapTo = (page: Page, hop: string, route: string) =>
  Effect.promise(() =>
    page.evaluate<number>(`(() => {
      const label = document.querySelector('[data-hop-label="${hop}"]').getBoundingClientRect();
      const scale = Number(document.querySelector("svg[data-scale]").getAttribute("data-scale"));
      const matrix = document.querySelector('[data-hop="${hop}"]').getScreenCTM();
      const points = ${literal(route)}.split(" ").map((pair) => pair.split(",").map(Number)).map(([x, y]) => ({ x: x * matrix.a + y * matrix.c + matrix.e, y: x * matrix.b + y * matrix.d + matrix.f }));
      let least = Infinity;

      for (let index = 0; index + 1 < points.length; index++) {
        const [a, b] = [points[index], points[index + 1]];

        for (let step = 0; step <= 40; step++) {
          const x = a.x + ((b.x - a.x) * step) / 40;
          const y = a.y + ((b.y - a.y) * step) / 40;
          const dx = Math.max(label.left - x, 0, x - label.right);
          const dy = Math.max(label.top - y, 0, y - label.bottom);

          least = Math.min(least, Math.hypot(dx, dy));
        }
      }

      return least / scale;
    })()`)
  );

describe("a rerouted hop's label", () => {
  it.live(
    "is placed beside the rerouted points, not the old route, in Plan view",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* showView(page, "plan");

        const old =
          (yield* attributeOf(page, '[data-hop="h-store"]', "data-route")) ??
          "";

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, segmentSelector("h-store", 0));

        yield* dragBy(page, from, screenDelta("plan", unit, { x: 2, y: 0 }));
        yield* waitForRevision(home, 1);
        yield* waitFor(page, '[data-hop-pending="h-store"]');
        yield* waitFor(page, '[data-hop-label="h-store"]');

        const rerouted =
          (yield* attributeOf(page, '[data-hop="h-store"]', "data-route")) ??
          "";

        assert.notStrictEqual(rerouted, old);

        const toNew = yield* labelGapTo(page, "h-store", rerouted);
        const toOld = yield* labelGapTo(page, "h-store", old);

        assert.isAbove(toNew, 2.5);
        assert.isBelow(toNew, toOld);
      }),
    90_000
  );
});

describe("the panel for what a drag would leave", () => {
  it.live(
    "lists what check would print for a drag of one structure, and for a resize",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { home, page } = yield* servedReview;
        const layoutPath = homeAt(home).layoutFile;

        const layoutPathText = yield* fs.readFileString(layoutPath);
        const accepted = yield* decodeLayout(layoutPathText);

        yield* showView(page, "plan");

        const unit = yield* unitOnScreen(page, "plan");

        const store = yield* middleOf(page, '[data-structure="proposals"]');

        yield* pressAndMove(
          page,
          store,
          screenDelta("plan", unit, { x: 0, y: -2.5 })
        );
        yield* waitForAllWarnings(page);

        const whileMoving = yield* warningsOf(page);

        yield* Effect.promise(() => page.mouse.up());
        yield* waitGone(page, "[data-drag-warnings]");

        const moved = yield* waitForRevision(home, 1);

        yield* Effect.promise(() => page.keyboard.press("Control+z"));
        yield* waitForRevision(home, 2);
        yield* Effect.promise(() =>
          page.locator('[data-structure="server"]').click()
        );
        yield* waitFor(page, '[data-resize-handle="se"]');

        const corner = yield* middleOf(page, '[data-resize-handle="se"]');

        yield* pressAndMove(
          page,
          corner,
          screenDelta("plan", unit, { x: 0.5, y: 3.5 })
        );
        yield* waitForAllWarnings(page);

        const whileResizing = yield* warningsOf(page);

        yield* Effect.promise(() => page.mouse.up());

        const resized = yield* waitForRevision(home, 3);

        const placedAfter = (changes: Proposals["layout"]) =>
          Arr.reduce(changes, accepted.structures, (structures, change) => {
            if (change.kind === "move") {
              return Arr.reduce(
                change.moves,
                structures,
                (all, { position, target }) => {
                  const at = all[target.id];

                  return at === undefined
                    ? all
                    : { ...all, [target.id]: { ...at, ...position } };
                }
              );
            }

            if (change.kind === "resize") {
              const at = structures[change.target.id];

              return at === undefined
                ? structures
                : {
                    ...structures,
                    [change.target.id]: { ...at, ...change.footprint },
                  };
            }

            return structures;
          });

        const checkedAfter = Effect.fnUntraced(function* (
          changes: Proposals["layout"]
        ) {
          const encoded = yield* Schema.encodeEffect(LayoutFile)({
            ...accepted,
            structures: placedAfter(changes),
          });

          yield* fs.writeFileString(layoutPath, encoded);

          const emptied = yield* Schema.encodeEffect(
            Schema.fromJsonString(Proposals)
          )({
            format: 1,
            layout: [],
            revision: resized.revision + 1,
          });

          yield* fs.writeFileString(homeAt(home).proposalsFile, emptied);

          const printed = yield* runCli(home, ["check", "--json", home]);

          return Arr.sort(
            Arr.map((yield* decodeReport(printed.stdout)).warnings, (problem) =>
              placed({
                message: problem.message,
                where:
                  problem.path === ""
                    ? problem.file
                    : `${problem.file} ${problem.path}`,
              })
            ),
            Order.String
          );
        });

        assert.isNotEmpty(whileMoving);
        assert.isNotEmpty(whileResizing);
        const checkedMoved = yield* checkedAfter(moved.layout);
        const checkedResized = yield* checkedAfter(resized.layout);
        assert.deepStrictEqual(asShown(whileMoving), checkedMoved);
        assert.deepStrictEqual(asShown(whileResizing), checkedResized);
      }).pipe(Effect.provide(NodeServices.layer)),
    120_000
  );

  it.live(
    "shows the reason in the panel when a drop would be refused, with the fix in words",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* showView(page, "plan");

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, segmentSelector("h-store", 0));

        yield* dragBy(page, from, screenDelta("plan", unit, { x: 1, y: 0 }));
        yield* waitForRevision(home, 1);
        yield* Effect.promise(() =>
          page.locator('[role="tab"][data-tab="pending"]').click()
        );
        yield* Effect.promise(() => page.locator("[data-accept-all]").click());
        yield* waitFor(page, "[data-saved-revision]");

        const store = yield* middleOf(page, '[data-structure="proposals"]');

        yield* pressAndMove(
          page,
          store,
          screenDelta("plan", unit, { x: 0, y: 2.5 })
        );
        yield* waitFor(page, "[data-drag-refusal]");

        const reason =
          (yield* Effect.promise(() =>
            page.locator("[data-drag-refusal]").first().textContent()
          )) ?? "";

        assert.include(reason, 'Reset the route of hop "h-store" first');
        assert.include(reason, "check reports as an error");

        yield* assertCount(page, "[data-drag-warning]", 0);
        yield* Effect.promise(() => page.mouse.up());
        yield* waitGone(page, "[data-drag-warnings]");
      }),
    120_000
  );

  it.live(
    "stays off the drawing: it covers no structure, tag, label or title",
    () =>
      Effect.gen(function* () {
        const { page } = yield* servedReview;

        yield* showView(page, "plan");

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, segmentSelector("h-store", 0));

        yield* pressAndMove(
          page,
          from,
          screenDelta("plan", unit, { x: 4, y: 0 })
        );
        yield* waitFor(page, "[data-drag-warning]");

        const panel = yield* panelBox(page);

        assert.isNotNull(panel);

        const boxes = yield* drawingBoxes(page);

        const covered = Arr.filter(
          boxes,
          (box) =>
            panel !== null &&
            box.left < panel.x + panel.width &&
            panel.x < box.right &&
            box.top < panel.y + panel.height &&
            panel.y < box.bottom
        );

        assert.deepStrictEqual(
          Arr.map(covered, ({ name }) => name),
          []
        );
        yield* Effect.promise(() => page.mouse.up());
      }),
    90_000
  );
});

describe("a group drag's hops", () => {
  it.live(
    "hides the lines, heads and packets of hops at a moving structure, not only their labels, and shows them again on the drop",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* showView(page, "plan");

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, '[data-zone-title-hit="loop"]');

        yield* pressAndMove(
          page,
          from,
          screenDelta("plan", unit, { x: 0.5, y: 2 })
        );
        yield* Effect.sleep("300 millis");

        const painted = (selector: string) =>
          Effect.promise(() =>
            page.evaluate<ReadonlyArray<string>>(
              `[...document.querySelectorAll(${literal(selector)})].filter((element) => getComputedStyle(element).visibility !== "hidden").map((element) => element.getAttribute("data-hop") ?? element.getAttribute("data-packet") ?? "")`
            )
          );

        const hopsPainted = yield* painted("[data-hop]");
        assert.deepStrictEqual(hopsPainted, []);
        const arrowheadsPainted = yield* painted("[data-hop] [data-arrowhead]");
        assert.deepStrictEqual(arrowheadsPainted, []);

        for (let look = 0; look < 3; look++) {
          const moving = yield* painted("[data-packet]");
          assert.deepStrictEqual(moving, [], `look ${look}`);
          yield* Effect.sleep("350 millis");
        }

        yield* Effect.promise(() => page.mouse.up());
        yield* waitForRevision(home, 1);
        yield* waitGone(page, "[data-drag-hidden]");
        const hopsPaintedAfterDrop = yield* painted("[data-hop]");
        assert.lengthOf(hopsPaintedAfterDrop, 4);
      }),
    120_000
  );
});

describe("the warnings while dragging", () => {
  it.live(
    "show nothing while a drag leaves the layout as clean as it was",
    () =>
      Effect.gen(function* () {
        const { page } = yield* servedReview;

        yield* showView(page, "plan");

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, segmentSelector("h-store", 0));

        yield* pressAndMove(
          page,
          from,
          screenDelta("plan", unit, { x: 0.5, y: 0 })
        );
        yield* waitFor(page, '[data-dragging-route="h-store"]');
        yield* Effect.sleep("600 millis");

        yield* assertCount(page, "[data-drag-warnings]", 0);
        yield* Effect.promise(() => page.mouse.up());
      })
  );

  it.live(
    "also show for a group drag, and go when the drag ends",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* showView(page, "plan");

        const unit = yield* unitOnScreen(page, "plan");
        const from = yield* middleOf(page, '[data-zone-title-hit="loop"]');

        yield* pressAndMove(
          page,
          from,
          screenDelta("plan", unit, { x: 7, y: 0 })
        );
        yield* waitFor(page, "[data-drag-warning]");

        const shown = yield* warningsOf(page);

        assert.isTrue(
          Arr.some(shown, ({ message }) =>
            Str.includes("zones of groups")(message)
          )
        );

        yield* Effect.promise(() => page.mouse.up());
        yield* waitForRevision(home, 1);
        yield* waitGone(page, "[data-drag-warning]");
      }),
    90_000
  );
});
