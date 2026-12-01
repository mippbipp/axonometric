import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import {
  Array as Arr,
  Effect,
  FiberSet,
  FileSystem,
  Path,
  Schema,
  Stream,
  String as Str,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import type { Page, Route } from "playwright";

import { cliRelease } from "../src/release.ts";
import {
  assertAttribute,
  assertCount,
  assertTextIncludes,
  attributeOf,
  boxesOf,
  click,
  count,
  openContext,
  textOf,
  waitFor,
  waitGone,
  waitTimeout,
} from "./browser.ts";
import { commitAll, git, initRepo, noGit } from "./git.ts";
import {
  openReviewMap,
  runCli,
  serveReviewMap,
  startServe,
  mapIn,
  homeAt,
} from "./harness.ts";

// These tests run a real serve in-process on a free port, open its page in
// Chromium, change the map files on disk and check what the page shows.

const panelTitle = '[data-structure-panel="server"] h2';

/** The review map served on a free port, open in Chromium at 1280 × 800. */
const servedReview = openReviewMap({});

/** Rewrites `data.mjs` in `home` with `edit` applied to its text. */
const editData = Effect.fnUntraced(function* (
  home: string,
  edit: (text: string) => string
) {
  const fs = yield* FileSystem.FileSystem;
  const file = homeAt(home).dataFile;

  const fileText = yield* fs.readFileString(file);
  yield* fs.writeFileString(file, edit(fileText));
}, Effect.provide(NodeServices.layer));

const rename = (from: string, to: string) => Str.replaceAll(from, to);

/** Goes to the saving chapter, pins the server, and zooms in twice. */
const settle = Effect.fnUntraced(function* (page: Page) {
  yield* Effect.promise(() =>
    page.locator('[data-chapter-rail] button[data-chapter="c-save"]').click()
  );
  yield* waitFor(page, '[data-walkthrough][data-chapter="c-save"]');
  yield* Effect.promise(() =>
    page.locator('[data-structure="server"]').click()
  );
  yield* waitFor(page, '[data-structure-panel="server"][data-pinned]');
  yield* Effect.promise(() =>
    page.getByRole("button", { name: "Zoom in" }).click()
  );
  yield* Effect.promise(() =>
    page.getByRole("button", { name: "Zoom in" }).click()
  );

  return yield* attributeOf(page, "svg[data-scale]", "data-scale");
});

const encodeText = Schema.encodeEffect(Schema.fromJsonString(Schema.String));

/** A new page that records each load. `open` goes to a URL and waits for the page to have loaded `loadCount` times. */
const watchedPage = Effect.gen(function* () {
  const context = yield* openContext;
  const page = yield* Effect.promise(() => context.newPage());
  const loads: Array<string> = [];

  page.on("load", () => {
    loads.push(page.url());
  });

  const open = (url: string, loadCount: number) =>
    Effect.promise(() => {
      const loaded = page.waitForEvent("load", {
        predicate: () => loads.length === loadCount,
        ...waitTimeout,
      });

      return page.goto(url).then(() => loaded);
    });

  return { loads, open, page };
});

/** Serves the page as release 0.0.1 had served it, for the first `times` loads, or every load. */
const asOlderRelease = Effect.fnUntraced(function* (
  page: Page,
  options: { readonly times?: number }
) {
  const served = `"history":"api/history","version":"${cliRelease}"`;
  const older = '"history":"api/history","version":"0.0.1"';
  const run = yield* FiberSet.makeRuntimePromise();

  const asOlder = (route: Route) =>
    run(
      Effect.gen(function* () {
        const response = yield* Effect.promise(() => route.fetch());
        const body = yield* Effect.promise(() => response.text());

        assert.include(body, served);

        yield* Effect.promise(() =>
          route.fulfill({ body: Str.replace(served, older)(body), response })
        );
      })
    );

  yield* Effect.promise(() =>
    page.route((address) => address.pathname === "/", asOlder, options)
  );
});

/**
 * Stands in for a server of another release on `url`'s port, in a child
 * process. Its events stream sends each of `lines` as one event's data and
 * stays open. Any other path answers a placeholder page, since the tests
 * only count that the tab loads one.
 */
const streamAs = Effect.fnUntraced(function* (
  url: string,
  lines: ReadonlyArray<string>
) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const events = yield* encodeText(
    Arr.join(
      Arr.map(lines, (line) => `data: ${line}\n\n`),
      ""
    )
  );
  const script = `require("node:http").createServer((request, response) => {
  if (request.url.startsWith("/api/events")) {
    response.writeHead(200, { "content-type": "text/event-stream" });
    response.write(${events});
  } else {
    response.writeHead(200, { "content-type": "text/html" });
    response.end("<title>another release</title>");
  }
}).listen(${new URL(url).port}, "127.0.0.1", () => console.log("listening"));`;
  const handle = yield* spawner.spawn(
    ChildProcess.make(process.execPath, ["-e", script])
  );

  yield* handle.stdout.pipe(
    Stream.decodeText(),
    Stream.splitLines,
    Stream.runHead
  );
});

interface Box {
  readonly height: number;
  readonly width: number;
  readonly x: number;
  readonly y: number;
}

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width &&
  b.x < a.x + a.width &&
  a.y < b.y + b.height &&
  b.y < a.y + a.height;

/** The controls a notice must never cover. */
const controls =
  '[data-chapter-rail], [data-chapter-rail] button, [data-playback-bar], button[aria-label="Zoom in"], button[aria-label="Zoom out"], button:has-text("Zoom to fit")';

/** Asserts that no box matching `notice` overlaps a control. */
const assertClearOfControls = Effect.fnUntraced(function* (
  page: Page,
  notice: string
) {
  const [shown] = yield* boxesOf(page, notice);
  const covered = yield* boxesOf(page, controls);

  assert.isDefined(shown);
  assert.isAbove(covered.length, 4);

  for (const control of covered) {
    if (shown !== undefined) {
      assert.isFalse(
        overlaps(shown, control),
        `${notice} covers a control at ${control.x},${control.y}`
      );
    }
  }
});

describe("live reload", () => {
  it.live(
    "applies a change to data.mjs, keeping the chapter, the selection and the zoom",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { errors, home, page, root } = yield* servedReview;
        const scale = yield* settle(page);

        yield* editData(home, rename('"Save server"', '"Write server"'));

        yield* Effect.promise(() =>
          page.waitForFunction(
            `document.querySelector('${panelTitle}')?.textContent === "Write server"`,
            undefined,
            waitTimeout
          )
        );

        const systemMd = yield* fs.readFileString(
          mapIn(root, "review").systemMdFile
        );

        const html = yield* fs.readFileString(mapIn(root, "review").pageFile);

        yield* assertAttribute(
          page,
          { name: "data-chapter", selector: "[data-walkthrough]" },
          "c-save"
        );

        yield* assertAttribute(
          page,
          { name: "data-structure", selector: '[data-selected="true"]' },
          "server"
        );

        const scaleText = yield* attributeOf(
          page,
          "svg[data-scale]",
          "data-scale"
        );

        assert.strictEqual(scaleText, scale);
        assert.include(systemMd, "Write server");
        assert.include(html, "Write server");
        assert.notInclude(html, `id="axonometric-served-page"`);
        assert.deepStrictEqual(errors, []);
      }).pipe(Effect.provide(NodeServices.layer)),
    60_000
  );

  it.live(
    "moves a structure in Plan view when the layout command changes layout.json, keeping the view, the chapter and the selection",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;
        const face = '[data-structure="server"] [data-face]';

        yield* settle(page);
        yield* Effect.promise(() =>
          page.locator('[data-view-toggle] [data-view="plan"]').click()
        );
        yield* waitFor(page, '[data-walkthrough][data-view="plan"]');

        const startX = yield* attributeOf(page, face, "x");
        const before = Number(startX);

        const moved = yield* runCli(home, [
          "layout",
          home,
          "server",
          "--x",
          "10",
        ]);

        assert.strictEqual(moved.exitCode, 0, moved.stderr);

        yield* Effect.promise(() =>
          page.waitForFunction(
            `Number(document.querySelector('${face}')?.getAttribute("x")) !== ${before}`,
            undefined,
            waitTimeout
          )
        );

        const movedX = yield* attributeOf(page, face, "x");
        // Two grid units along x, at 60 screen units each.
        assert.strictEqual(Number(movedX) - before, 120);

        yield* assertAttribute(
          page,
          { name: "data-view", selector: "[data-walkthrough]" },
          "plan"
        );

        yield* assertAttribute(
          page,
          { name: "data-chapter", selector: "[data-walkthrough]" },
          "c-save"
        );

        yield* assertAttribute(
          page,
          { name: "data-structure", selector: '[data-selected="true"]' },
          "server"
        );
      }),
    60_000
  );

  it.live(
    "shows a validation error over the last good map, and clears it once fixed",
    () =>
      Effect.gen(function* () {
        const { home, page } = yield* servedReview;

        yield* settle(page);
        yield* editData(home, rename('"Save server"', '""'));
        yield* waitFor(page, "[data-map-error]");

        const banner = yield* textOf(page, "[data-map-error]");

        assert.include(banner, "Open pages keep the last good map");
        assert.notInclude(banner, "wrote nothing");
        assert.include(banner, "structures[2].name");

        const problem = yield* textOf(page, "[data-map-problem]");

        assert.match(problem, /^error data\.mjs structures\[2\]\.name: /u);
        assert.strictEqual(problem, Str.trimStart(problem));
        const brokenTitle = yield* textOf(page, panelTitle);
        assert.strictEqual(brokenTitle, "Save server");

        yield* editData(home, rename('name: ""', 'name: "Fixed server"'));
        yield* waitGone(page, "[data-map-error]");

        const fixedTitle = yield* textOf(page, panelTitle);
        assert.strictEqual(fixedTitle, "Fixed server");
      }),
    60_000
  );

  it.live(
    "says the server stopped, and recovers when it starts again",
    () =>
      Effect.gen(function* () {
        const { home, page, serve } = yield* servedReview;
        const { port } = new URL(serve.url);

        yield* serve.stop;
        yield* waitFor(page, "[data-server-stopped]");

        yield* assertTextIncludes(
          page,
          "[data-server-stopped]",
          "Server stopped"
        );

        yield* startServe(home, ["--port", port]);
        yield* waitGone(page, "[data-server-stopped]");

        yield* assertCount(page, "[data-structure]", 2);
      }),
    60_000
  );

  it.live(
    "reloads a page another release served once the stream names the server's release",
    () =>
      Effect.gen(function* () {
        const { url } = yield* serveReviewMap({}, []);
        const { loads, open, page } = yield* watchedPage;

        yield* asOlderRelease(page, { times: 1 });
        yield* open(url, 2);
        yield* waitFor(page, "[data-structure]");

        assert.lengthOf(
          loads,
          2,
          "loads of the page: the one an older release served, then the reload into the server's own"
        );
      }).pipe(Effect.provide(NodeServices.layer)),
    60_000
  );

  it.live(
    "reloads only once when every load of the page names another release than the stream",
    () =>
      Effect.gen(function* () {
        const { url } = yield* serveReviewMap({}, []);
        const { loads, open, page } = yield* watchedPage;

        yield* asOlderRelease(page, {});
        yield* open(url, 2);
        yield* waitFor(page, "[data-server-stopped]");

        assert.lengthOf(
          loads,
          2,
          "loads of the page: the first, then one reload that still differs"
        );
      }).pipe(Effect.provide(NodeServices.layer)),
    60_000
  );

  for (const { label, lines } of [
    {
      label: "names another release",
      lines: ['{"_tag":"Connected","version":"9.9.9"}'],
    },
    { label: "opens with an event it can't read", lines: ["not-json"] },
  ]) {
    it.live(
      `reloads an open page when the stream it reconnects to ${label}`,
      () =>
        Effect.gen(function* () {
          const { serve, url } = yield* serveReviewMap({}, []);
          const { loads, open, page } = yield* watchedPage;

          yield* open(url, 1);
          yield* waitFor(page, "[data-structure]");

          const reloaded = page.waitForEvent("load", {
            predicate: () => loads.length === 2,
            ...waitTimeout,
          });

          yield* serve.stop;
          yield* streamAs(url, lines);
          yield* Effect.promise(() => reloaded);

          assert.lengthOf(
            loads,
            2,
            "loads of the page: the first, then the reload once the stream came back"
          );
        }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
      60_000
    );
  }

  it.live(
    "asks before a reload into another release drops an answer not yet sent",
    () =>
      Effect.gen(function* () {
        const { serve, url } = yield* serveReviewMap({}, []);
        const { loads, open, page } = yield* watchedPage;
        const asked: Array<string> = [];

        page.on("dialog", (dialog) => {
          asked.push(dialog.type());
          void dialog.dismiss();
        });

        yield* open(url, 1);
        yield* click(page, '[data-chapter-rail] button[data-chapter="c-save"]');
        yield* click(page, '[data-structure="server"]');
        yield* click(page, '[role="tab"][data-tab="questions"]');
        yield* click(page, '[data-question="Q-S1"] [data-answer-open="Q-S1"]');
        yield* Effect.promise(() =>
          page
            .locator('[data-question="Q-S1"] [data-note-text]')
            .fill("Half an answer")
        );

        const dialog = page.waitForEvent("dialog", waitTimeout);

        yield* serve.stop;
        yield* streamAs(url, ['{"_tag":"Connected","version":"9.9.9"}']);
        yield* Effect.promise(() => dialog);

        yield* waitFor(page, "[data-server-stopped]");

        const kept = yield* Effect.promise(() =>
          page.locator('[data-question="Q-S1"] [data-note-text]').inputValue()
        );

        assert.deepStrictEqual(asked, ["beforeunload"]);
        assert.lengthOf(loads, 1, "loads of the page: only the first");
        assert.strictEqual(kept, "Half an answer");
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000
  );

  it.live.skipIf(noGit)(
    "links a source added while serving to GitHub, in the panel and SYSTEM.md",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { home, page, root } = yield* servedReview;

        yield* fs.makeDirectory(path.join(root, "src"));
        yield* fs.writeFileString(
          path.join(root, "src", "server.ts"),
          "export {};\n"
        );
        yield* initRepo(root);
        yield* git(root, [
          "remote",
          "add",
          "origin",
          "git@github.com:mippbipp/review.git",
        ]);

        const commit = yield* commitAll(root, "add the server");

        yield* settle(page);
        yield* editData(
          home,
          (text) => `${Str.replace("export default {", "const data = {")(text)}
data.structures[2].sources = [{ path: "src/server.ts", commit: "${commit}" }];
export default data;
`
        );

        const url = `https://github.com/mippbipp/review/blob/${commit}/src/server.ts`;
        const link = `[data-structure-panel="server"] [data-source="src/server.ts"] a`;

        yield* waitFor(page, link);

        const systemMd = yield* fs.readFileString(
          mapIn(root, "review").systemMdFile
        );

        const linkHref = yield* attributeOf(page, link, "href");
        assert.strictEqual(linkHref, url);
        assert.include(systemMd, `(${url})`);
      }).pipe(Effect.provide(NodeServices.layer)),
    60_000
  );

  for (const width of [1280, 900]) {
    it.live(
      `shows the error banner and the stopped notice clear of every control at ${width}×800`,
      () =>
        Effect.gen(function* () {
          const { home, page, serve } = yield* servedReview;

          yield* Effect.promise(() =>
            page.setViewportSize({ height: 800, width })
          );
          // Every name blanked gives a long list of problems, which must
          // scroll inside the banner instead of reaching the playback bar.
          yield* editData(home, (text) =>
            Str.replaceAll(/name: "[^"]*"/gu, 'name: ""')(text)
          );
          yield* waitFor(page, "[data-map-error]");
          const mapProblemCount = yield* count(page, "[data-map-problem]");
          assert.isAbove(mapProblemCount, 8);
          yield* assertClearOfControls(page, "[data-map-error]");

          yield* serve.stop;
          yield* waitFor(page, "[data-server-stopped]");
          yield* assertClearOfControls(page, "[data-server-stopped]");
          yield* assertClearOfControls(page, "[data-map-error]");
        }),
      60_000
    );
  }
});
