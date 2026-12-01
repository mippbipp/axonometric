import { LayoutFile, Revision } from "@axonometric/contracts";
import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { Effect, FileSystem, Path, Schema } from "effect";

import {
  assertCount,
  assertTextIncludes,
  click,
  openUrl,
  waitFor,
  waitGone,
} from "./browser.ts";
import { fullMap } from "./fixtures.ts";
import {
  makeHome,
  openReviewMap,
  readIn,
  runCli,
  startServe,
  mapKeys,
  mapIn,
} from "./harness.ts";

const decodeLayout = Schema.decodeUnknownEffect(LayoutFile);

const decodeRevision = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Revision)
);

const pendingProposals = `${JSON.stringify(
  {
    format: 1,
    layout: [
      {
        id: "move-engineer",
        kind: "move",
        moves: [
          {
            position: { x: 0, y: 4 },
            target: { id: "engineer", kind: "structure" },
          },
        ],
      },
      {
        footprint: { d: 2, w: 3 },
        id: "resize-page",
        kind: "resize",
        target: { id: "page", kind: "structure" },
      },
    ],
    revision: 1,
  },
  null,
  2
)}\n`;

const servedWithPending = Effect.gen(function* () {
  const opened = yield* openReviewMap({
    [mapKeys("review").proposalsFile]: pendingProposals,
  });

  yield* click(opened.page, '[role="tab"][data-tab="pending"]');
  yield* waitFor(opened.page, "[data-pending-list]");

  return opened;
});

const exists = Effect.fnUntraced(function* (root: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  return yield* fs.exists(path.join(root, file));
}, Effect.provide(NodeServices.layer));

describe("accepting layout changes in the page", () => {
  it.live(
    "accepts one change from its button, and the pending look goes",
    () =>
      Effect.gen(function* () {
        const { errors, page, root } = yield* servedWithPending;

        yield* assertCount(page, '[data-structure][data-pending="true"]', 2);

        yield* Effect.promise(() =>
          page
            .getByRole("button", { name: "Accept the move of Engineer" })
            .click()
        );

        yield* waitFor(page, '[data-saved-revision="1"]');
        yield* assertTextIncludes(
          page,
          "[data-saved-revision]",
          "Saved revision 1: Move Engineer"
        );

        yield* waitGone(
          page,
          '[data-structure="engineer"][data-pending="true"]'
        );
        yield* waitGone(page, '[data-accepted-outline="engineer"]');
        yield* waitGone(page, '[data-pending-change="move"]');

        yield* assertCount(
          page,
          '[data-structure="page"][data-pending="true"]',
          1
        );
        yield* assertCount(page, "[data-pending-change]", 1);

        const historyFileExists = yield* exists(
          root,
          mapKeys("review").revisionFile(1)
        );

        assert.isTrue(historyFileExists, "history/0001.json");
        assert.deepStrictEqual(errors, []);
      }),
    60_000
  );

  it.live(
    "accepts all with the typed message, says nothing is left, and rebuilds what build writes",
    () =>
      Effect.gen(function* () {
        const { errors, page, root } = yield* servedWithPending;

        yield* Effect.promise(() =>
          page.getByLabel("Revision message (optional)").fill("Tidy the loop")
        );
        yield* Effect.promise(() =>
          page.getByRole("button", { name: "Accept all" }).click()
        );

        yield* waitFor(page, '[data-saved-revision="1"]');
        yield* waitGone(page, '[data-structure][data-pending="true"]');
        yield* waitGone(page, "[data-accepted-outline]");
        yield* assertCount(page, "[data-pending-change]", 0);

        const firstRevisionText = yield* readIn(
          root,
          mapKeys("review").revisionFile(1)
        );

        const revision = yield* decodeRevision(firstRevisionText);

        assert.strictEqual(revision.message, "Tidy the loop");

        yield* waitFor(page, "[data-pending-list]");
        yield* assertTextIncludes(
          page,
          "[data-pending-list]",
          "Nothing is pending"
        );
        yield* assertCount(page, "[data-accept-all]", 0);

        const systemMd = yield* readIn(root, mapKeys("review").systemMdFile);
        const readOnly = yield* readIn(root, mapKeys("review").pageFile);

        const built = yield* runCli(root, [
          "build",
          mapIn(root, "review").home,
        ]);

        assert.strictEqual(built.exitCode, 0, built.stderr);
        assert.strictEqual(
          built.files[mapKeys("review").systemMdFile],
          systemMd
        );
        assert.strictEqual(built.files[mapKeys("review").pageFile], readOnly);
        assert.deepStrictEqual(errors, []);
      }),
    60_000
  );

  it.live(
    "takes the page's own drag, then accepts it as revision 1 and a second drag as revision 2",
    () =>
      Effect.gen(function* () {
        const fullMapFiles = yield* fullMap;
        const root = yield* makeHome(fullMapFiles);
        const { home } = mapIn(root, "review");
        const serve = yield* startServe(home, ["--port", "0"]);
        const { page } = yield* openUrl(serve.url);

        yield* Effect.promise(() =>
          page.setViewportSize({ height: 800, width: 1280 })
        );
        yield* Effect.promise(() =>
          page.locator('[role="tab"][data-tab="pending"]').click()
        );

        const drag = Effect.fnUntraced(function* (to: number) {
          const box = yield* Effect.promise(() =>
            page.locator('[data-structure="engineer"]').first().boundingBox()
          );

          assert.isNotNull(box);

          const from = {
            x: (box?.x ?? 0) + (box?.width ?? 0) / 2,
            y: (box?.y ?? 0) + (box?.height ?? 0) / 2,
          };

          yield* Effect.promise(() => page.mouse.move(from.x, from.y));
          yield* Effect.promise(() => page.mouse.down());
          yield* Effect.promise(() =>
            page.mouse.move(from.x, from.y + to, { steps: 12 })
          );
          yield* Effect.promise(() => page.mouse.up());
        });

        yield* drag(120);
        yield* waitFor(page, '[data-pending-change="move"]');
        yield* Effect.promise(() =>
          page.getByRole("button", { name: "Accept all" }).click()
        );
        yield* waitFor(page, '[data-saved-revision="1"]');

        yield* drag(-60);
        yield* waitFor(page, '[data-pending-change="move"]');
        yield* Effect.promise(() =>
          page.getByRole("button", { name: "Accept all" }).click()
        );
        yield* waitFor(page, '[data-saved-revision="2"]');

        const firstRevisionText = yield* readIn(
          root,
          mapKeys("review").revisionFile(1)
        );

        const first = yield* decodeRevision(firstRevisionText);

        const secondRevisionText = yield* readIn(
          root,
          mapKeys("review").revisionFile(2)
        );

        const second = yield* decodeRevision(secondRevisionText);

        assert.strictEqual(first.revision, 1);
        assert.strictEqual(second.revision, 2);
        assert.notStrictEqual(first.layout.revision, second.layout.revision);
        assert.notDeepEqual(first.layout.structures, second.layout.structures);
        const layoutText = yield* readIn(root, mapKeys("review").layoutFile);
        const decodedLayout = yield* decodeLayout(layoutText);
        assert.deepStrictEqual(decodedLayout, second.layout);
      }).pipe(Effect.provide(NodeServices.layer)),
    60_000
  );
});
