import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect, String as Str } from "effect";
import type { Page } from "playwright";

import {
  assertCount,
  attributeOf,
  attributesOf,
  assertTextIncludes,
  centreOf,
  click,
  goToChapterPaused,
  showViewFitted,
  waitFor,
  waitTimeout,
  choose,
} from "./browser.ts";
import { crosses, drawingReport } from "./drawing-report.ts";
import type { Drawn, DrawingReport } from "./drawing-report.ts";
import { openReviewMap, proposalsOrEmpty } from "./harness.ts";

const served = openReviewMap({});

const waitForChapters = (page: Page, home: string, wanted: number) =>
  Effect.gen(function* () {
    for (let tries = 0; tries < 60; tries += 1) {
      const held = yield* proposalsOrEmpty(home);

      if ((held.chapters ?? []).length === wanted) {
        return held;
      }

      yield* Effect.promise(() => page.waitForTimeout(100));
    }

    return yield* proposalsOrEmpty(home);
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

const keysOnGrip = Effect.fnUntraced(function* (
  page: Page,
  hop: string,
  keys: ReadonlyArray<string>
) {
  yield* Effect.promise(() =>
    page.locator(`[data-play="${hop}"] [data-sort-grip]`).focus()
  );

  for (const key of keys) {
    yield* Effect.promise(() => page.keyboard.press(key));
  }
});

const playRows = (page: Page) =>
  Effect.promise(() =>
    page.evaluate<ReadonlyArray<string>>(
      `[...document.querySelectorAll("[data-play]")].map((row) => row.getAttribute("data-play") + "|" + row.querySelector("span")?.textContent + "|" + row.getAttribute("data-play-pending")).sort()`
    )
  );

const unpin = Effect.fnUntraced(function* (page: Page) {
  yield* Effect.promise(() => page.keyboard.press("Escape"));
  yield* Effect.promise(() => page.keyboard.press("Escape"));
  yield* waitFor(page, "[data-chapter-editor]");
});

const makeGroup = Effect.fnUntraced(function* (page: Page, title: string) {
  yield* click(page, '[data-structure="server"]');
  yield* Effect.promise(() =>
    page.locator('[data-structure="server"]').click({ modifiers: ["Shift"] })
  );
  yield* Effect.promise(() =>
    page.locator('[data-structure="proposals"]').click({ modifiers: ["Shift"] })
  );
  yield* click(page, '[data-control="add-group"]');
  yield* waitFor(page, "[data-new-group]");
  yield* Effect.promise(() =>
    page.locator("[data-new-group-title]").fill(title)
  );
  yield* click(page, "[data-new-group-submit]");
  yield* waitFor(page, "[data-pending-zone]");
});

describe("creating a group", () => {
  it.live(
    "from two selected structures, drawn in the pending look in both views",
    () =>
      Effect.gen(function* () {
        const { errors, home, page } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* makeGroup(page, "Data layer");

        const held = yield* proposalsOrEmpty(home);

        assert.strictEqual(held.groups?.length, 1);
        assert.deepStrictEqual(
          Arr.map(held.structures ?? [], ({ change }) =>
            change.action === "group" ? change.structure : ""
          ),
          ["server", "proposals"]
        );

        for (const which of ["iso", "plan"] as const) {
          yield* showViewFitted(page, which);
          yield* assertCount(page, "[data-pending-zone]", 1);

          yield* assertCount(
            page,
            '[data-structure="server"][data-pending="true"]',
            1
          );
        }

        yield* assertTextIncludes(page, "[data-side-index]", "Data layer");
        assert.deepStrictEqual(errors, []);
      }),
    90_000
  );

  it.live(
    "empty, from the same form with nothing selected",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* served;

        yield* click(page, '[data-control="add-group"]');
        yield* Effect.promise(() =>
          page.locator("[data-new-group-title]").fill("Spare")
        );
        yield* assertTextIncludes(
          page,
          "[data-new-group-members]",
          "starts empty"
        );
        yield* click(page, "[data-new-group-submit]");
        yield* click(page, '[role="tab"][data-tab="pending"]');
        yield* waitFor(page, "[data-review-item]");

        const held = yield* proposalsOrEmpty(home);

        assert.strictEqual(held.groups?.length, 1);
        assert.deepStrictEqual(held.structures ?? [], []);
      }),
    90_000
  );
});

describe("renaming a group", () => {
  it.live(
    "from the zone's title and the group's panel, drawing the zone pending, and refuses a title another group has",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* served;

        yield* goToChapterPaused(page, "c-all");

        const title = yield* middleOf(page, '[data-zone-title-hit="loop"]');

        yield* Effect.promise(() => page.mouse.click(title.x, title.y));
        yield* waitFor(page, '[data-group-panel="loop"]');

        yield* Effect.promise(() =>
          page.locator("[data-group-title]").fill("The save loop")
        );
        yield* click(page, "[data-group-rename]");
        yield* waitFor(page, '[data-pending-zone="loop"]');

        yield* click(page, '[role="tab"][data-tab="pending"]');
        yield* waitFor(page, '[data-review-kind="group"]');
        yield* assertTextIncludes(
          page,
          '[data-review-kind="group"]',
          "Rename the group The loop to The save loop"
        );
        yield* click(page, '[role="tab"][data-tab="details"]');

        const held = yield* proposalsOrEmpty(home);

        assert.deepStrictEqual(
          Arr.map(held.groups ?? [], ({ change }) => change),
          [{ action: "rename", group: "loop", title: "The save loop" }]
        );

        yield* Effect.promise(() =>
          page.locator("[data-group-title]").fill("The loop")
        );
        yield* click(page, "[data-group-rename]");
        yield* Effect.promise(() =>
          page
            .locator('[data-pending-zone="loop"]')
            .waitFor({ state: "detached", ...waitTimeout })
        );

        yield* Effect.promise(() =>
          page.locator("[data-group-title]").fill("People")
        );
        yield* click(page, "[data-group-rename]");
        yield* waitFor(page, "[data-group-failure]");
        yield* assertTextIncludes(
          page,
          "[data-group-failure]",
          "already has a group"
        );

        const titleBox = page.getByLabel("Title", { exact: true });
        const failureId = yield* attributeOf(
          page,
          "[data-group-failure]",
          "id"
        );

        const value = yield* Effect.promise(() =>
          titleBox.getAttribute("aria-invalid")
        );
        assert.strictEqual(value, "true");
        assert.include(
          (yield* Effect.promise(() =>
            titleBox.getAttribute("aria-describedby")
          )) ?? "",
          failureId ?? "no id"
        );

        yield* Effect.promise(() => titleBox.fill("People 2"));
        yield* assertCount(page, "[data-group-failure]", 0);
        const after = yield* Effect.promise(() =>
          titleBox.getAttribute("aria-invalid")
        );
        assert.strictEqual(after, null);
      }),
    90_000
  );
});

describe("a chapter proposal", () => {
  it.live(
    "shows its pending look in its chapter and in no other",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* click(page, '[data-structure="server"]');
        yield* click(page, '[data-chapter-toggle="hide"]');
        yield* waitFor(page, '[data-chapter-mark="hide"]');

        const held = yield* waitForChapters(page, home, 1);

        assert.strictEqual(held.chapters?.length, 1);

        yield* assertCount(
          page,
          '[data-chapter-mark="hide"][data-chapter-mark-of="server"]',
          1
        );

        yield* goToChapterPaused(page, "c-all");
        yield* assertCount(page, '[data-structure="server"]', 1);
        yield* assertCount(page, "[data-chapter-mark]", 0);

        yield* assertCount(
          page,
          '[data-structure="server"][data-pending="true"]',
          0
        );

        yield* goToChapterPaused(page, "c-save");

        yield* assertCount(
          page,
          '[data-structure="server"][data-pending="true"]',
          1
        );
      }),
    90_000
  );

  it.live(
    "reveals a structure in its chapter, from the panel's list",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* click(page, '[data-reveal="pull-request"]');
        yield* waitForChapters(page, home, 1);
        yield* waitFor(
          page,
          '[data-chapter-mark="reveal"][data-chapter-mark-of="pull-request"]'
        );

        yield* goToChapterPaused(page, "c-page");
        yield* assertCount(page, "[data-chapter-mark]", 0);
        yield* assertCount(page, '[data-structure="pull-request"]', 0);
      }),
    90_000
  );

  it.live(
    "hides a structure whose reveal waits for the agent",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* click(page, '[data-reveal="pull-request"]');
        yield* waitForChapters(page, home, 1);
        yield* click(page, "[data-ready-for-review]");
        yield* waitFor(page, "[data-review-dialog][data-open]");
        yield* click(page, "[data-review-close]");
        yield* waitForChapters(page, home, 0);

        yield* Effect.promise(() =>
          page
            .locator('[data-structure="pull-request"]')
            .click({ button: "right" })
        );
        yield* waitFor(page, '[data-structure-menu="pull-request"]');
        yield* assertTextIncludes(
          page,
          '[data-menu="chapter-toggle"]',
          "Hide from this chapter"
        );
        yield* click(page, '[data-menu="chapter-toggle"]');

        const held = yield* waitForChapters(page, home, 1);

        assert.deepStrictEqual(
          Arr.map(held.chapters ?? [], ({ change }) => change),
          [{ action: "hide", chapter: "c-save", structure: "pull-request" }]
        );
      }),
    90_000
  );

  it.live(
    "hides from the context menu",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* Effect.promise(() =>
          page
            .locator('[data-structure="proposals"]')
            .click({ button: "right" })
        );
        yield* waitFor(page, '[data-structure-menu="proposals"]');
        yield* assertTextIncludes(
          page,
          '[data-menu="chapter-toggle"]',
          "Hide from this chapter"
        );
        yield* click(page, '[data-menu="chapter-toggle"]');
        yield* waitForChapters(page, home, 1);
        yield* waitFor(page, '[data-chapter-mark="hide"]');
      }),
    90_000
  );

  it.live(
    "reorders the plays by dragging a row",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* served;

        yield* goToChapterPaused(page, "c-save");

        const from = yield* centreOf(
          page,
          '[data-play="h-store"] [data-sort-grip]'
        );

        const to = yield* centreOf(page, '[data-play="h-note"]');

        yield* Effect.promise(() => page.mouse.move(from.x, from.y));
        yield* Effect.promise(() => page.mouse.down());
        yield* Effect.promise(() =>
          page.mouse.move(to.x, to.y - 12, { steps: 8 })
        );
        yield* Effect.promise(() => page.mouse.up());

        const held = yield* waitForChapters(page, home, 1);

        assert.deepStrictEqual(
          Arr.map(held.chapters ?? [], ({ change }) =>
            change.action === "order" ? change.plays : []
          ),
          [["h-store", "h-note", "h-save"]]
        );
      }),
    90_000
  );

  it.live(
    "reorders the plays with the keyboard",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* keysOnGrip(page, "h-note", ["Space", "ArrowDown", "Space"]);

        const held = yield* waitForChapters(page, home, 1);

        assert.deepStrictEqual(
          Arr.map(held.chapters ?? [], ({ change }) =>
            change.action === "order" ? change.plays : []
          ),
          [["h-save", "h-note", "h-store"]]
        );
        yield* waitFor(page, '[data-play-pending="order"]');
      }),
    90_000
  );

  it.live(
    "keeps the other rows' numbers and pending state while a row is picked up",
    () =>
      Effect.gen(function* () {
        const { page } = yield* served;

        yield* goToChapterPaused(page, "c-save");

        const before = yield* playRows(page);

        yield* keysOnGrip(page, "h-note", ["Space", "ArrowDown"]);
        yield* waitFor(page, '[data-play="h-note"][data-grabbed]');

        const during = yield* playRows(page);

        assert.deepStrictEqual(during, before);

        yield* Effect.promise(() => page.keyboard.press("Escape"));
        yield* waitFor(page, '[data-play="h-note"]:not([data-grabbed])');

        const after = yield* playRows(page);

        assert.deepStrictEqual(after, before);
      }),
    90_000
  );

  it.live(
    "names the hop on the grip, with its ends and pending words",
    () =>
      Effect.gen(function* () {
        const { page } = yield* served;

        yield* goToChapterPaused(page, "c-save");

        const grip = '[data-play="h-note"] [data-sort-grip]';
        const named = yield* attributeOf(page, grip, "aria-label");

        assert.strictEqual(
          named,
          "Reorder pins a note, Engineer to Map page. Press Space to pick up, arrow keys to move, Space to drop."
        );

        yield* keysOnGrip(page, "h-note", ["Space", "ArrowDown", "Space"]);
        yield* waitFor(page, '[data-play-pending="order"]');

        const pending = yield* attributeOf(page, grip, "aria-label");

        assert.strictEqual(
          pending,
          "Reorder pins a note, Engineer to Map page, Proposed order. Press Space to pick up, arrow keys to move, Space to drop."
        );
      }),
    90_000
  );

  it.live(
    "disables the grip when the chapter plays one hop",
    () =>
      Effect.gen(function* () {
        const { page } = yield* served;

        yield* goToChapterPaused(page, "c-page");
        yield* waitFor(page, "[data-play] [data-sort-grip][disabled]");
        yield* assertCount(page, "[data-play] [data-sort-grip]", 1);
        yield* assertCount(page, "[data-play] [data-sort-grip][disabled]", 1);
      }),
    90_000
  );

  it.live(
    "disables the grips once the server stops, putting back a row picked up",
    () =>
      Effect.gen(function* () {
        const { page, serve } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* assertCount(
          page,
          "[data-play] [data-sort-grip]:not([disabled])",
          3
        );

        const before = yield* playRows(page);

        yield* keysOnGrip(page, "h-store", ["Space", "ArrowUp"]);
        yield* waitFor(page, '[data-play="h-store"][data-grabbed]');
        yield* serve.stop;
        yield* waitFor(page, "[data-server-stopped]");
        yield* waitFor(page, "[data-play] [data-sort-grip][disabled]");
        yield* waitFor(page, '[data-play="h-store"]:not([data-grabbed])');

        const order = yield* attributesOf(page, "[data-play]", "data-play");
        const after = yield* playRows(page);

        assert.deepStrictEqual(order, ["h-note", "h-save", "h-store"]);
        assert.deepStrictEqual(after, before);
        yield* assertCount(
          page,
          "[data-play] [data-sort-grip]:not([disabled])",
          0
        );
      }),
    90_000
  );

  it.live(
    "adds a hop to a chapter and flags the ends it hasn't revealed",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* served;

        yield* goToChapterPaused(page, "c-page");
        yield* choose(page, "[data-add-play-hop]", "h-store");
        yield* click(page, "[data-add-play-submit]");
        yield* waitForChapters(page, home, 1);
        yield* waitFor(page, '[data-play="h-store"][data-play-pending="play"]');

        yield* waitFor(page, '[data-play="h-store"] [data-play-lacks]');
      }),
    90_000
  );
});

describe("the Pending tab", () => {
  it.live(
    "lists diagram changes and chapter changes in separate sections, each item once",
    () =>
      Effect.gen(function* () {
        const { page } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* makeGroup(page, "Data layer");
        yield* unpin(page);
        yield* click(page, '[data-reveal="pull-request"]');
        yield* click(page, '[role="tab"][data-tab="pending"]');
        yield* waitFor(page, '[data-review-section="chapter"]');

        yield* assertCount(page, "[data-review-section]", 2);

        yield* assertTextIncludes(
          page,
          '[data-review-section="diagram"] h3',
          "Diagram changes"
        );

        yield* assertTextIncludes(
          page,
          '[data-review-section="chapter"] h3',
          "Chapter changes"
        );

        yield* assertCount(
          page,
          '[data-review-section="chapter"] [data-review-kind="chapter"]',
          1
        );

        yield* assertCount(
          page,
          '[data-review-section="diagram"] [data-review-kind="chapter"]',
          0
        );

        const ids = yield* Effect.promise(() =>
          page.evaluate<ReadonlyArray<string>>(
            `[...document.querySelectorAll("[data-side-panel] [data-review-item]")].map((row) => row.getAttribute("data-review-item"))`
          )
        );

        assert.isAbove(ids.length, 2);
        assert.strictEqual(new Set(ids).size, ids.length, Arr.join(ids, ", "));
        yield* assertCount(page, "[data-pending-structures]", 0);

        yield* assertCount(
          page,
          "[data-side-panel] h3:text-is('Structure proposals')",
          0
        );
      }),
    90_000
  );
});

const ringsOverText = (report: DrawingReport): ReadonlyArray<string> => {
  const text: ReadonlyArray<Drawn> = [...report.text, ...report.chips];

  return Arr.flatMap(report.rings, ({ id, segment }) =>
    Arr.flatMap(text, (other) =>
      crosses(segment, other.polygon) ? [`${id} × ${other.id}`] : []
    )
  );
};

const reportOf = (page: Page) =>
  Effect.promise(() => page.evaluate<DrawingReport>(drawingReport));

describe("the pending rings and lines", () => {
  it.live(
    "stay clear of every name tag, chip, zone title and hop label, in both views",
    () =>
      Effect.gen(function* () {
        const { errors, page } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* makeGroup(page, "Data layer");
        yield* unpin(page);
        yield* click(page, '[data-reveal="pull-request"]');
        yield* waitFor(page, '[data-chapter-mark="reveal"]');
        yield* click(page, '[data-structure="proposals"]');
        yield* click(page, '[data-chapter-toggle="hide"]');
        yield* waitFor(page, '[data-chapter-mark="hide"]');
        yield* unpin(page);

        for (const which of ["iso", "plan"] as const) {
          yield* showViewFitted(page, which);

          const report = yield* reportOf(page);

          assert.isAbove(report.rings.length, 4, `${which}: no rings drawn`);
          assert.isAbove(
            Arr.filter(report.text, ({ id }) => Str.startsWith("title:")(id))
              .length,
            0,
            `${which}: no zone titles drawn`
          );
          assert.deepStrictEqual(ringsOverText(report), [], which);
        }

        assert.deepStrictEqual(errors, []);
      }),
    90_000
  );
});

const words = (found: ReadonlyArray<{ isNew: boolean; message: string }>) =>
  Arr.join(
    Arr.map(found, ({ isNew, message }) => `${isNew ? "NEW " : ""}${message}`),
    " | "
  );

const warnings = (page: Page) =>
  Effect.promise(() =>
    page.evaluate<ReadonlyArray<{ isNew: boolean; message: string }>>(
      `[...document.querySelectorAll("[data-drag-warning]")].map((item) => ({ message: item.querySelector("[data-warning-message]").textContent, isNew: item.getAttribute("data-warning-new") === "true" }))`
    )
  );

describe("the warnings panel for group and chapter proposals", () => {
  it.live(
    "warns, marked New from this change, while the new group's form is open",
    () =>
      Effect.gen(function* () {
        const { page } = yield* served;

        yield* goToChapterPaused(page, "c-all");
        yield* click(page, '[data-structure="server"]');
        yield* Effect.promise(() =>
          page
            .locator('[data-structure="server"]')
            .click({ modifiers: ["Shift"] })
        );
        yield* Effect.promise(() =>
          page
            .locator('[data-structure="proposals"]')
            .click({ modifiers: ["Shift"] })
        );
        yield* click(page, '[data-control="add-group"]');
        yield* Effect.promise(() =>
          page.locator("[data-new-group-title]").fill("Data layer")
        );
        yield* waitFor(page, "[data-drag-warnings]");

        const open = yield* warnings(page);

        assert.isTrue(
          Arr.some(
            open,
            ({ isNew, message }) =>
              isNew &&
              /zones of groups "loop" and "data-layer-\w+" overlap/u.test(
                message
              )
          ),
          words(open)
        );
        yield* assertTextIncludes(
          page,
          "[data-warning-badge]",
          "New from this change"
        );

        yield* click(page, "[data-new-group-submit]");
        yield* waitFor(page, "[data-pending-zone]");

        const sent = yield* warnings(page);

        assert.isTrue(
          Arr.some(sent, ({ message }) => Str.includes("overlap")(message)),
          words(sent)
        );
      }),
    90_000
  );

  it.live(
    "warns for a chapter proposal, in the chapter viewed",
    () =>
      Effect.gen(function* () {
        const { page } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* makeGroup(page, "Data layer");
        yield* unpin(page);
        yield* click(page, '[data-reveal="pull-request"]');
        yield* waitFor(page, "[data-drag-warnings]");

        const shown = yield* warnings(page);

        assert.isTrue(
          Arr.some(
            shown,
            ({ isNew, message }) =>
              isNew &&
              Str.includes("overlap")(message) &&
              Str.includes('chapter "c-save"')(message)
          ),
          words(shown)
        );
      }),
    90_000
  );
});

describe("the chapter details for a proposal", () => {
  it.live(
    "say Proposed order on the rows an order moved, and explain play and unplay",
    () =>
      Effect.gen(function* () {
        const { page } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* keysOnGrip(page, "h-note", ["Space", "ArrowDown", "Space"]);
        yield* waitFor(page, '[data-play-pending="order"]');

        const moved = yield* Effect.promise(() =>
          page.evaluate<ReadonlyArray<string>>(
            `[...document.querySelectorAll('[data-play-pending="order"] [data-play-state]')].map((el) => el.textContent)`
          )
        );

        assert.isAbove(moved.length, 0);
        assert.isTrue(Arr.every(moved, (said) => said === "Proposed order"));

        yield* click(page, '[data-play-toggle="h-store"]');
        yield* waitFor(page, '[data-play-pending="unplay"]');

        yield* assertTextIncludes(
          page,
          '[data-play-pending="unplay"] [data-play-state]',
          "Proposed to stop playing"
        );

        yield* choose(page, "[data-add-play-hop]", "h-pr");
        yield* click(page, "[data-add-play-submit]");
        yield* waitFor(page, '[data-play-pending="play"]');

        yield* assertTextIncludes(
          page,
          '[data-play-pending="play"] [data-play-state]',
          "Proposed to play"
        );
      }),
    90_000
  );

  it.live(
    "show a key for the looks in use, and only those",
    () =>
      Effect.gen(function* () {
        const { page } = yield* served;

        yield* goToChapterPaused(page, "c-save");
        yield* assertCount(page, "[data-chapter-legend]", 0);

        yield* click(page, '[data-reveal="pull-request"]');
        yield* waitFor(page, '[data-legend="reveal"]');
        yield* assertTextIncludes(
          page,
          '[data-legend="reveal"]',
          "Proposed to show"
        );
        yield* assertCount(page, '[data-legend="hide"]', 0);

        yield* click(page, '[data-structure="proposals"]');
        yield* click(page, '[data-chapter-toggle="hide"]');
        yield* unpin(page);
        yield* waitFor(page, '[data-legend="hide"]');
        yield* assertTextIncludes(
          page,
          '[data-legend="hide"]',
          "Proposed to hide"
        );

        yield* goToChapterPaused(page, "c-page");
        yield* assertCount(page, "[data-chapter-legend]", 0);
      }),
    90_000
  );
});
