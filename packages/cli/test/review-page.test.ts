import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect, Option } from "effect";
import type { Page } from "playwright";

import {
  assertCount,
  assertTextIncludes,
  centreOf,
  click,
  inPage,
  literal,
  press,
  showView,
  textOf,
  unitOnScreen,
  waitFor,
  waitForMapInert,
  waitGone,
  waitTimeout,
} from "./browser.ts";
import {
  openReviewMap,
  readProposals,
  runCli,
  waitForRevision,
} from "./harness.ts";

type Clipboard = "allowed" | "blocked" | "missing";

const servedReview = (clipboard: Clipboard = "allowed") =>
  Effect.gen(function* () {
    const opened = yield* openReviewMap({});

    yield* Effect.promise(() =>
      opened.page.evaluate(`
        (() => {
          const written = [];
          window.__copied = written;
          ${
            clipboard === "missing"
              ? "delete Navigator.prototype.clipboard;"
              : `Object.defineProperty(navigator, "clipboard", {
            configurable: true,
            value: {
              writeText: (text) =>
                ${clipboard === "allowed" ? "(written.push(text), Promise.resolve())" : 'Promise.reject(new DOMException("blocked", "NotAllowedError"))'},
            },
          });`
          }
        })()
      `)
    );

    return opened;
  });

const pinServer = Effect.fnUntraced(function* (page: Page) {
  yield* click(page, '[data-chapter-rail] button[data-chapter="c-save"]');
  yield* waitFor(page, '[data-walkthrough][data-chapter="c-save"]');
  yield* click(page, '[data-structure="server"]');
  yield* waitFor(page, '[data-structure-panel="server"][data-pinned]');
});

const pinNote = Effect.fnUntraced(function* (page: Page, text: string) {
  yield* Effect.promise(() =>
    page
      .locator("[data-structure-panel] [data-notes-section] [data-note-text]")
      .fill(text)
  );
  yield* click(
    page,
    "[data-structure-panel] [data-notes-section] [data-note-send]"
  );
});

const copiedText = (page: Page) =>
  Effect.promise(() =>
    page.evaluate<ReadonlyArray<string>>("window.__copied ?? []")
  );

describe("a note on a structure", () => {
  it.live(
    "is saved as a proposal, shown by a marker on the map and in the Pending list",
    () =>
      Effect.gen(function* () {
        const { errors, home, page } = yield* servedReview();

        yield* pinServer(page);
        yield* pinNote(page, "Why a server, not a file watcher?");

        yield* waitFor(page, '[data-note-marker="server"]');
        yield* waitFor(page, '[data-panel-note][data-note-state="open"]');

        const proposals = yield* readProposals(home);

        assert.deepStrictEqual(
          Arr.map(proposals.notes ?? [], ({ target, text }) => [
            target.kind === "spot" ? "spot" : target.id,
            text,
          ]),
          [["server", "Why a server, not a file watcher?"]]
        );

        yield* click(page, '[role="tab"][data-tab="pending"]');
        yield* waitFor(page, '[data-review-item][data-review-state="open"]');
        yield* assertTextIncludes(
          page,
          "[data-review-list]",
          "Why a server, not a file watcher?"
        );
        yield* assertTextIncludes(
          page,
          '[role="tab"][data-tab="pending"]',
          "Pending · 1"
        );
        assert.deepStrictEqual(errors, []);
      }),
    60_000
  );

  it.live("is sent from the box with Ctrl+Enter or ⌘+Enter, on every OS", () =>
    Effect.gen(function* () {
      const { home, page } = yield* servedReview();
      const box =
        "[data-structure-panel] [data-notes-section] [data-note-text]";

      yield* pinServer(page);

      for (const [text, keys] of [
        ["Sent with Ctrl", "Control+Enter"],
        ["Sent with Cmd", "Meta+Enter"],
      ] as const) {
        yield* Effect.promise(() => page.locator(box).fill(text));
        yield* press(page, keys);
        yield* waitFor(page, `[data-panel-note]:has-text(${literal(text)})`);
      }

      const proposals = yield* readProposals(home);

      assert.deepStrictEqual(
        Arr.map(proposals.notes ?? [], ({ text }) => text),
        ["Sent with Ctrl", "Sent with Cmd"]
      );
    })
  );

  it.live("can be discarded while it is open", () =>
    Effect.gen(function* () {
      const { home, page } = yield* servedReview();

      yield* pinServer(page);
      yield* pinNote(page, "A thought I will take back");
      yield* waitFor(page, '[data-note-marker="server"]');

      yield* click(page, '[role="tab"][data-tab="pending"]');
      yield* Effect.promise(() =>
        page
          .locator('[data-review-item] button:has-text("Discard")')
          .first()
          .click()
      );
      yield* waitGone(page, '[data-note-marker="server"]');

      const proposals = yield* readProposals(home);

      assert.deepStrictEqual(proposals.notes ?? [], []);
    }).pipe(Effect.provide(NodeServices.layer))
  );
});

describe("the Ready for review button", () => {
  it.live(
    "freezes batch 1, copies the prompt it shows, marks the note as waiting for the agent, and sends later edits to batch 2",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview();

        yield* pinServer(page);
        yield* pinNote(page, "Why a server?");
        yield* waitFor(page, '[data-note-marker="server"]');
        yield* click(page, "[data-ready-for-review]");
        yield* waitFor(page, "[data-review-dialog][data-open]");

        const copied = yield* copiedText(page);
        const prompt = copied[0] ?? "";

        assert.include(prompt, "batch 1");

        const dialog = yield* textOf(page, "[data-review-dialog]");

        assert.include(dialog, "The prompt is copied");
        assert.include(dialog, "summary");
        assert.include(dialog, `${home}/proposals.json`);

        const shown = yield* Effect.promise(() =>
          page.locator("[data-review-prompt]").inputValue()
        );

        assert.strictEqual(shown, prompt);

        const frozen = yield* readProposals(home);

        assert.strictEqual(frozen.batches?.length, 1);
        assert.strictEqual(frozen.notes?.length, 0);

        yield* click(page, "[data-review-close]");
        yield* waitGone(page, "[data-review-dialog][data-open]");

        yield* click(page, '[role="tab"][data-tab="pending"]');
        yield* waitFor(page, "[data-waiting-for-agent]");

        yield* assertCount(
          page,
          '[data-review-item] button:has-text("Discard")',
          0
        );
        yield* assertTextIncludes(
          page,
          "[data-waiting-for-agent]",
          "waiting for the agent"
        );

        yield* click(page, '[role="tab"][data-tab="details"]');
        yield* pinNote(page, "Second question");
        yield* waitFor(page, '[data-panel-note][data-note-state="open"]');
        yield* click(page, "[data-ready-for-review]");
        yield* waitFor(page, "[data-review-dialog][data-open]");

        yield* assertTextIncludes(page, "[data-review-title]", "Batch 2");
        assert.include((yield* copiedText(page)).at(-1) ?? "", "batch 2");

        const proposals = yield* readProposals(home);

        assert.deepStrictEqual(
          Arr.map(proposals.batches ?? [], ({ items, number }) => [
            number,
            items.length,
          ]),
          [
            [1, 1],
            [2, 1],
          ]
        );
      }),
    90_000
  );

  for (const how of ["Close", "Escape"] as const) {
    it.live(
      `puts focus on the Pending tab when the review dialog closes with ${how}`,
      () =>
        Effect.gen(function* () {
          const { page } = yield* servedReview();

          yield* pinServer(page);
          yield* pinNote(page, "Why a server?");
          yield* waitFor(page, '[data-note-marker="server"]');
          yield* click(page, "[data-ready-for-review]");
          yield* waitFor(page, "[data-review-dialog][data-open]");

          if (how === "Close") {
            yield* click(page, "[data-review-close]");
          } else {
            yield* press(page, "Escape");
          }

          yield* waitGone(page, "[data-review-dialog][data-open]");

          const focused = yield* inPage<string | null>(
            page,
            `document.activeElement?.getAttribute("data-tab") ?? document.activeElement?.tagName ?? null`
          );

          assert.strictEqual(focused, "pending");
        }),
      60_000
    );
  }

  it.live(
    "leaves the page's keys off while it is open, and Escape only closes it",
    () =>
      Effect.gen(function* () {
        const { page } = yield* servedReview();
        const walkthrough = (name: string) =>
          inPage<string | null>(
            page,
            `document.querySelector("[data-walkthrough]").getAttribute(${literal(name)})`
          );
        const editPressed = () =>
          inPage<string | null>(
            page,
            `document.querySelector("[data-edit-toggle]").getAttribute("aria-pressed")`
          );

        yield* pinServer(page);
        yield* pinNote(page, "Why a server?");
        yield* waitFor(page, '[data-note-marker="server"]');

        const editBefore = yield* editPressed();

        yield* click(page, "[data-ready-for-review]");
        yield* waitFor(page, "[data-review-dialog][data-open]");
        yield* Effect.promise(() => page.locator("[data-review-copy]").focus());

        for (const key of ["]", "ArrowRight", "v", "e"]) {
          yield* press(page, key);
        }

        yield* press(page, "Escape");
        yield* waitGone(page, "[data-review-dialog][data-open]");

        const chapter = yield* walkthrough("data-chapter");
        const view = yield* walkthrough("data-view");
        const editAfter = yield* editPressed();

        assert.strictEqual(chapter, "c-save");
        assert.strictEqual(view, "iso");
        assert.strictEqual(editAfter, editBefore);
        yield* assertCount(
          page,
          '[data-structure-panel="server"][data-pinned]',
          1
        );

        yield* press(page, "v");
        yield* waitFor(page, '[data-walkthrough][data-view="plan"]');
      }),
    60_000
  );

  it.live(
    "is named by its title, covers the page, and closes on Escape",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview();
        const covered = `document.querySelector("[data-map-layer]").closest("[inert]") !== null`;

        yield* pinServer(page);
        yield* pinNote(page, "Why a server?");
        yield* waitFor(page, '[data-note-marker="server"]');
        yield* click(page, "[data-ready-for-review]");
        yield* waitFor(page, "[data-review-dialog][data-open]");

        const named = yield* Effect.promise(() =>
          page.getByRole("dialog", { name: /^Batch 1 is ready/u }).count()
        );

        assert.strictEqual(named, 1);
        yield* waitForMapInert(page);
        const whileOpen = yield* inPage<boolean>(page, covered);

        assert.isTrue(whileOpen);

        yield* press(page, "Escape");
        yield* waitGone(page, "[data-review-dialog][data-open]");

        const afterwards = yield* inPage<boolean>(page, covered);

        assert.isFalse(afterwards);

        const proposals = yield* readProposals(home);

        assert.strictEqual(proposals.batches?.length, 1);
      }),
    60_000
  );

  it.live(
    "shows the prompt in a box with its text selected when the clipboard is blocked",
    () =>
      Effect.gen(function* () {
        const { page } = yield* servedReview("blocked");

        yield* pinServer(page);
        yield* pinNote(page, "Why a server?");
        yield* waitFor(page, '[data-note-marker="server"]');
        yield* click(page, "[data-ready-for-review]");
        yield* waitFor(page, "[data-review-dialog][data-open]");

        yield* assertTextIncludes(
          page,
          "[data-review-dialog]",
          "Your browser blocked the clipboard"
        );

        const box = page.locator("[data-review-prompt]");

        const selected = yield* Effect.promise(() =>
          page.evaluate<string>(
            `(() => {
              const field = document.querySelector("[data-review-prompt]");
              return field.value.slice(field.selectionStart, field.selectionEnd);
            })()`
          )
        );

        const focused = yield* Effect.promise(() =>
          page.evaluate<boolean>(
            `document.activeElement === document.querySelector("[data-review-prompt]")`
          )
        );

        const value = yield* Effect.promise(() => box.inputValue());

        assert.isTrue(focused);
        assert.isAbove(value.length, 0);
        assert.strictEqual(selected, value);
        assert.include(value, "batch 1");
      }),
    60_000
  );

  it.live(
    "shows the prompt in a box with its text selected when the page has no clipboard",
    () =>
      Effect.gen(function* () {
        const { page } = yield* servedReview("missing");

        yield* pinServer(page);
        yield* pinNote(page, "Why a server?");
        yield* waitFor(page, '[data-note-marker="server"]');
        yield* click(page, "[data-ready-for-review]");
        yield* waitFor(page, "[data-review-dialog][data-open]");

        yield* assertTextIncludes(
          page,
          "[data-review-dialog]",
          "Your browser blocked the clipboard"
        );

        const box = page.locator("[data-review-prompt]");

        const selected = yield* Effect.promise(() =>
          page.evaluate<string>(
            `(() => {
              const field = document.querySelector("[data-review-prompt]");
              return field.value.slice(field.selectionStart, field.selectionEnd);
            })()`
          )
        );

        const focused = yield* Effect.promise(() =>
          page.evaluate<boolean>(
            `document.activeElement === document.querySelector("[data-review-prompt]")`
          )
        );

        const value = yield* Effect.promise(() => box.inputValue());

        assert.isTrue(focused);
        assert.isAbove(value.length, 0);
        assert.strictEqual(selected, value);
        assert.include(value, "batch 1");
      }),
    60_000
  );
});

const sendOne = Effect.fnUntraced(function* (page: Page, text: string) {
  yield* pinServer(page);
  yield* pinNote(page, text);
  yield* waitFor(page, '[data-note-marker="server"]');
  yield* click(page, "[data-ready-for-review]");
  yield* waitFor(page, "[data-review-dialog][data-open]");
  yield* click(page, "[data-review-close]");
  yield* waitGone(page, "[data-review-dialog][data-open]");
});

const onlyItem = Effect.fnUntraced(function* (home: string) {
  const proposals = yield* readProposals(home);
  const batch = Option.getOrThrow(Arr.head(proposals.batches ?? []));
  const item = Option.getOrThrow(Arr.head(batch.items));

  return item.id;
});

describe("the agent's verdicts", () => {
  it.live(
    "shows each verdict and reason after verdict and commit run in the CLI, and keeps a rejected note, across a reload, until it is dismissed",
    () =>
      Effect.gen(function* () {
        const { errors, home, page } = yield* servedReview();

        yield* sendOne(page, "Why a server?");

        const id = yield* onlyItem(home);

        const verdict = yield* runCli(home, [
          "verdict",
          home,
          id,
          "rejected",
          "--reason",
          "The page already polls nothing.",
        ]);

        assert.strictEqual(verdict.exitCode, 0, verdict.stderr);

        const commit = yield* runCli(home, ["commit", home]);

        assert.strictEqual(commit.exitCode, 0, commit.stderr);

        yield* waitFor(page, '[data-panel-note][data-note-state="reviewed"]');

        const panel = yield* textOf(page, "[data-structure-panel]");

        assert.include(panel, "Rejected");
        assert.include(panel, "The page already polls nothing.");

        yield* click(page, '[role="tab"][data-tab="pending"]');
        yield* waitFor(page, '[data-verdict="rejected"]');
        yield* assertTextIncludes(
          page,
          "[data-review-list]",
          "The page already polls nothing."
        );

        yield* assertCount(
          page,
          '[data-note-marker="server"][data-note-rejected="true"]',
          1
        );
        assert.deepStrictEqual(errors, []);

        yield* Effect.promise(() => page.reload());
        yield* pinServer(page);
        yield* waitFor(page, '[data-note-marker="server"]');

        yield* click(page, '[role="tab"][data-tab="pending"]');
        yield* Effect.promise(() =>
          page.locator(`[data-dismiss="${id}"]`).click()
        );
        yield* waitGone(page, '[data-note-marker="server"]');
        yield* waitGone(page, "[data-review-item]");
      }).pipe(Effect.provide(NodeServices.layer)),
    90_000
  );

  it.live(
    "puts an edited rejected note in the next batch",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview();

        yield* sendOne(page, "Why a server?");

        const id = yield* onlyItem(home);

        yield* runCli(home, [
          "verdict",
          home,
          id,
          "rejected",
          "--reason",
          "No.",
        ]);
        yield* runCli(home, ["commit", home]);

        yield* click(page, '[role="tab"][data-tab="pending"]');
        yield* click(page, `[data-reopen="${id}"]`);
        yield* Effect.promise(() =>
          page
            .locator("[data-review-list] [data-note-text]")
            .fill("Why a server, given the page polls nothing?")
        );
        yield* click(page, "[data-review-list] [data-note-send]");
        yield* waitFor(page, "[data-reopened-from]");

        const open = yield* readProposals(home);
        const note = Option.getOrThrow(Arr.head(open.notes ?? []));

        assert.strictEqual(
          note.text,
          "Why a server, given the page polls nothing?"
        );
        assert.deepStrictEqual(open.replaces, { [note.id]: id });

        yield* click(page, "[data-ready-for-review]");
        yield* waitFor(page, "[data-review-dialog][data-open]");

        const proposals = yield* readProposals(home);
        const second = Option.getOrThrow(Arr.get(proposals.batches ?? [], 1));

        assert.strictEqual(second.number, 2);
        assert.deepStrictEqual(
          Arr.map(second.items, (item) => item.id),
          [note.id]
        );

        const review = yield* runCli(home, ["review", home]);

        assert.include(review.stdout, "Batch 2");
        assert.include(review.stdout, `replaces: ${id}`);
      }).pipe(Effect.provide(NodeServices.layer)),
    90_000
  );
});

describe("the CLI and the page writing at once", () => {
  it.live(
    "a commit running while the page writes a note loses neither",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview();

        yield* sendOne(page, "Batch one note");

        const id = yield* onlyItem(home);

        yield* runCli(home, ["verdict", home, id, "accepted"]);

        yield* Effect.all(
          [
            pinNote(page, "Note typed during the commit"),
            runCli(home, ["commit", home]),
          ],
          { concurrency: "unbounded" }
        );

        yield* waitFor(page, '[data-panel-note][data-note-state="open"]');
        yield* waitFor(page, '[data-panel-note][data-note-state="reviewed"]');

        const proposals = yield* readProposals(home);

        assert.strictEqual(
          proposals.batches?.[0]?.committed?.revision,
          1,
          "the commit landed"
        );
        assert.deepStrictEqual(
          Arr.map(proposals.notes ?? [], ({ text }) => text),
          ["Note typed during the commit"]
        );
      }).pipe(Effect.provide(NodeServices.layer)),
    90_000
  );
});

describe("a layout change frozen in a batch", () => {
  it.live(
    "draws a structure moved again after the freeze at its newer spot",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview();
        const engineer = '[data-structure="engineer"]';

        yield* showView(page, "plan");
        yield* Effect.promise(() => page.locator(engineer).focus());
        yield* press(page, "Alt+ArrowRight");
        yield* waitForRevision(home, 1);

        const frozenAt = yield* centreOf(page, engineer);

        yield* click(page, "[data-ready-for-review]");
        yield* waitFor(page, "[data-review-dialog][data-open]");
        yield* click(page, "[data-review-close]");
        yield* waitGone(page, "[data-review-dialog][data-open]");

        yield* Effect.promise(() => page.locator(engineer).focus());
        yield* press(page, "Shift+Alt+ArrowDown");

        const proposals = yield* waitForRevision(home, 3);

        assert.deepStrictEqual(
          Arr.flatMap(proposals.layout, (change) =>
            change.kind === "move"
              ? Arr.map(change.moves, ({ position }) => position)
              : []
          ),
          [{ x: 0.5, y: 2 }]
        );

        const unit = yield* unitOnScreen(page, "plan");
        const centreY = `(() => { const box = document.querySelector(${literal(engineer)}).getBoundingClientRect(); return box.y + box.height / 2; })()`;

        yield* Effect.promise(() =>
          page.waitForFunction(
            `Math.abs(${centreY} - ${frozenAt.y} - ${unit * 2}) < ${unit / 4}`,
            undefined,
            waitTimeout
          )
        );
      }),
    90_000
  );
});
