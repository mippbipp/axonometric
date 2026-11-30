import { pathToFileURL } from "node:url";

import { editStorage } from "@axonometric/contracts";
import { assert } from "@effect/vitest";
import { Array as Arr, Effect, Record, Schema, String as Str } from "effect";
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";

// Browser tests build a map through the CLI, open the HTML file it wrote in
// Chromium, and check what's on screen. They drive Playwright from Node,
// because a Vitest browser-mode test page can't read a file:// page, or a
// page that `serve` serves from another origin.

// Each test file launches Chromium once, on its first page, and
// test/browser-setup.ts closes it after the file, even when a test failed.
// Vitest runs without isolation (see vitest.config.ts), so the test files in
// one worker share this module, but it runs the setup file again for each.
// Every test still gets a fresh browser context, so storage, theme and
// viewport don't carry over.
let browser: Promise<Browser> | undefined;

/** Closes the test file's Chromium, if it launched one. */
export const closeBrowser = () => {
  const launched = browser;

  browser = undefined;

  return launched?.then((open) => open.close());
};

/** A new browser context, closed with the scope. */
export const openContext = Effect.acquireRelease(
  Effect.promise(() => {
    // WebMCP puts document.modelContext on the page, and its executeTool
    // runs a registered tool as an agent would.
    browser ??= chromium.launch({
      args: ["--enable-features=WebMCP"],
    });

    return browser.then((launched) =>
      launched.newContext({ viewport: { height: 640, width: 1024 } })
    );
  }),
  (context) => Effect.promise(() => context.close())
);

/**
 * Opens `url` and records page errors and every request off the disk. A
 * served page has Edit off until someone turns it on, so the page opens with
 * it on, which most tests need. Pass `edit: false` to open it as a first visit
 * would find it. The choice is stored once per tab, so a test can turn Edit
 * off and reload to see it kept.
 */
export const openUrl = Effect.fnUntraced(function* (
  url: string,
  options?: {
    readonly edit?: boolean;
    /** Runs in the page before its own scripts, as `page.addInitScript` does. */
    readonly initScript?: string;
  }
) {
  const context = yield* openContext;
  const page = yield* Effect.promise(() => context.newPage());

  if (options?.edit !== false) {
    yield* Effect.promise(() =>
      page.addInitScript((storage) => {
        try {
          if (sessionStorage.getItem("seeded-edit") === null) {
            sessionStorage.setItem("seeded-edit", "1");
            localStorage.setItem(storage.key, storage.on);
          }
        } catch {
          // A file:// page may not use storage, and has no Edit to turn on.
        }
      }, editStorage)
    );
  }

  if (options?.initScript !== undefined) {
    yield* Effect.promise(() => page.addInitScript(options.initScript ?? ""));
  }

  const requests: Array<string> = [];
  const errors: Array<string> = [];

  page.on("request", (request) => {
    if (!Str.startsWith("file:")(request.url())) {
      requests.push(request.url());
    }
  });

  page.on("pageerror", (error) => {
    errors.push(error.message);
  });

  yield* Effect.promise(() => page.goto(url));

  yield* Effect.promise(() =>
    page.locator("[data-structure]").first().waitFor({ state: "attached" })
  );

  return { errors, page, requests };
});

/** Opens the HTML file `file`, as `openUrl` does. */
export const openPage = (file: string) => openUrl(pathToFileURL(file).href);

/** The on-screen boxes of every element matching `selector`. */
export const boxesOf = Effect.fnUntraced(function* (
  page: Page,
  selector: string
) {
  const elements = yield* Effect.promise(() => page.locator(selector).all());

  const boxes = yield* Effect.forEach(
    elements,
    (element) => Effect.promise(() => element.boundingBox()),
    { concurrency: 1 }
  );

  return Arr.filter(boxes, (box) => box !== null);
});

/**
 * `value` as a JavaScript literal, for building the expression strings that
 * `page.evaluate` and `page.waitForFunction` run in the page.
 */
export const literal = (value: string | null) => JSON.stringify(value);

/** The `name` attribute of every element matching `selector`, in order. */
export const attributesOf = Effect.fnUntraced(function* (
  page: Page,
  selector: string,
  name: string
) {
  const elements = yield* Effect.promise(() => page.locator(selector).all());

  const values = yield* Effect.forEach(
    elements,
    (element) => Effect.promise(() => element.getAttribute(name)),
    { concurrency: 1 }
  );

  return Arr.filter(values, (value) => value !== null);
});

/** How long a page test waits for the page to show something. */
export const waitTimeout = { timeout: 15_000 };

/** The map's two views. */
export type View = "iso" | "plan";

/** Runs `expression` in the page and returns what it gives. */
export const inPage = <A>(page: Page, expression: string) =>
  Effect.promise(() => page.evaluate<A>(expression));

/** Waits until an element matching `selector` is on the page. */
export const waitFor = (page: Page, selector: string) =>
  Effect.promise(() => page.locator(selector).first().waitFor(waitTimeout));

/**
 * Waits until the drag warnings panel lists a warning and has every chapter
 * checked. The page checks the chapter on screen first and the rest after,
 * so until then a warning may name a later chapter than `check` would.
 */
export const waitForAllWarnings = (page: Page) =>
  Effect.promise(() =>
    page
      .locator(
        "[data-drag-warnings]:has([data-drag-warning]) [data-drag-warnings-heading]:not([data-checking])"
      )
      .first()
      .waitFor(waitTimeout)
  );

/**
 * Waits until the add form has found its spot for the draft as it stands and
 * the warnings panel has checked it. Both happen off the page's main thread,
 * so the form's spot, outline and warnings lag behind a change to its fields.
 */
export const waitForAddForm = (page: Page) =>
  Effect.promise(() =>
    page
      .locator(
        "[data-add-structure]:not([data-checking]) [data-add-hint]:not([data-finding])"
      )
      .waitFor(waitTimeout)
  );

/**
 * Waits until a dialog or page has made the map inert. ui-sdk's popup makes
 * the rest of the page inert after the next paint, not in the click that
 * opens it, so a read straight after the dialog shows can still see it live.
 */
export const waitForMapInert = (page: Page) =>
  Effect.promise(() =>
    page.waitForFunction(
      `document.querySelector("[data-map-layer]").closest("[inert]") !== null`,
      undefined,
      waitTimeout
    )
  );

/** Waits until no element matching `selector` is on the page. */
export const waitGone = (page: Page, selector: string) =>
  Effect.promise(() =>
    page
      .locator(selector)
      .first()
      .waitFor({ state: "detached", ...waitTimeout })
  );

/**
 * Clicks the element matching `selector`. More than one match fails the
 * test, so a click can't land on a different element than the test means.
 */
export const click = (page: Page, selector: string) =>
  Effect.promise(() => page.locator(selector).click());

/**
 * Opens the select whose trigger matches `selector` and picks the option with
 * the value `choice`, the way an engineer does: a click on the trigger, then
 * a click on the option in the list.
 */
export const choose = (page: Page, selector: string, choice: string) =>
  click(page, selector).pipe(
    Effect.andThen(click(page, `[role="option"][data-choice="${choice}"]`))
  );

/** Presses `key`, such as `+` or `Control+z`, on the page. */
export const press = (page: Page, key: string) =>
  Effect.promise(() => page.keyboard.press(key));

/** How many elements match `selector`, shown or hidden. */
export const count = (page: Page, selector: string) =>
  Effect.promise(() => page.locator(selector).count());

/**
 * What the tooltip says when the pointer rests on the element matching
 * `selector`: moves the pointer away first so a tooltip left open by an
 * earlier hover is gone, hovers the element, waits for ui-sdk to open its
 * tooltip, and returns the text. Fails if none opens.
 */
export const tooltipOn = Effect.fnUntraced(function* (
  page: Page,
  selector: string
) {
  const open = page.locator("[role=tooltip][data-open]").first();

  yield* Effect.promise(() => page.mouse.move(0, 0));
  yield* Effect.promise(() =>
    open.waitFor({ state: "detached", ...waitTimeout })
  );
  yield* Effect.promise(() => page.locator(selector).first().hover());
  yield* Effect.promise(() => open.waitFor(waitTimeout));

  return yield* Effect.promise(() =>
    open.textContent().then((text) => text ?? "")
  );
});

/** The text of the first element matching `selector`, or "" when it has none. */
export const textOf = (page: Page, selector: string) =>
  Effect.promise(() =>
    page
      .locator(selector)
      .first()
      .textContent()
      .then((text) => text ?? "")
  );

/** The attribute `name` of the first element matching `selector`. */
export const attributeOf = (page: Page, selector: string, name: string) =>
  Effect.promise(() => page.locator(selector).first().getAttribute(name));

/** Fails the test unless exactly `expected` elements match `selector`. */
export const assertCount = Effect.fnUntraced(function* (
  page: Page,
  selector: string,
  expected: number
) {
  const found = yield* count(page, selector);

  assert.strictEqual(found, expected);
});

/** Fails the test unless the first element matching `selector` has text containing `expected`. */
export const assertTextIncludes = Effect.fnUntraced(function* (
  page: Page,
  selector: string,
  expected: string
) {
  const text = yield* textOf(page, selector);

  assert.include(text, expected);
});

/** Fails the test unless attribute `name` of the first element matching `target.selector` is `expected`. */
export const assertAttribute = Effect.fnUntraced(function* (
  page: Page,
  target: { readonly name: string; readonly selector: string },
  expected: string | null
) {
  const found = yield* attributeOf(page, target.selector, target.name);

  assert.strictEqual(found, expected);
});

/**
 * Waits until the first element matching `selector` has every attribute in
 * `attributes` set to its value, and fails the test if it never does. The
 * page applies a pointer move or hover in a later task than the event, so
 * reading an attribute straight after one can come too early.
 */
export const waitForAttributes = (
  page: Page,
  selector: string,
  attributes: Record.ReadonlyRecord<string, string>
) => {
  const checks = Arr.map(
    Record.toEntries(attributes),
    ([name, value]) =>
      `element.getAttribute(${literal(name)}) === ${literal(value)}`
  );

  return Effect.promise(() =>
    page.waitForFunction(
      `((element) => element !== null && ${Arr.join(checks, " && ")})(document.querySelector(${literal(selector)}))`,
      undefined,
      waitTimeout
    )
  );
};

/** The computed stroke colour of the element matching `selector`. */
export const strokeOf = (page: Page, selector: string) =>
  inPage<string>(
    page,
    `getComputedStyle(document.querySelector(${literal(selector)})).stroke`
  );

/** The middle of the element matching `selector`, in window pixels. */
export const centreOf = Effect.fnUntraced(function* (
  page: Page,
  selector: string
) {
  const box = yield* Effect.promise(() =>
    page.locator(selector).first().boundingBox()
  );

  assert.isNotNull(box, `${selector} isn't on screen`);

  return box === null
    ? { x: 0, y: 0 }
    : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
});

/** Opens chapter `id` from the chapter rail. */
export const goToChapter = Effect.fnUntraced(function* (
  page: Page,
  id: string
) {
  yield* click(page, `[data-chapter-rail] button[data-chapter="${id}"]`);
  yield* waitFor(page, `[data-walkthrough][data-chapter="${id}"]`);
});

/**
 * Opens chapter `id` and pauses its packets, so they stay off the lines and
 * a packet's selection doesn't bring a hidden label in.
 */
export const goToChapterPaused = Effect.fnUntraced(function* (
  page: Page,
  id: string
) {
  yield* goToChapter(page, id);
  yield* click(page, '[data-playback-controls] [data-control="pause"]');
});

/** Switches to `view` with the view toggle. */
export const showView = Effect.fnUntraced(function* (page: Page, view: View) {
  yield* click(page, `[data-view-toggle] [data-view="${view}"]`);
  yield* waitFor(page, `[data-walkthrough][data-view="${view}"]`);
});

/**
 * Switches to `view` and zooms to fit. A switch keeps the zoom; 0 fits the
 * chapter in this view.
 */
export const showViewFitted = Effect.fnUntraced(function* (
  page: Page,
  view: View
) {
  yield* showView(page, view);
  yield* press(page, "0");
});

/** One grid unit along x or y on screen, at the view's current zoom. */
export const unitOnScreen = Effect.fnUntraced(function* (
  page: Page,
  view: View
) {
  const scale = yield* attributeOf(page, "svg[data-scale]", "data-scale");

  return (view === "plan" ? 60 : Math.hypot(36, 18)) * Number(scale);
});

/** The viewport's current zoom, as the `data-scale` on the canvas, run in the page. */
export const scaleExpression =
  'Number(document.querySelector("svg[data-scale]").dataset.scale)';

/** The viewport's current zoom, as the `data-scale` on the canvas. */
export const scaleOf = (page: Page) => inPage<number>(page, scaleExpression);

/**
 * Where the drawing sits in the window: the world group's screen matrix as
 * `[scale, x, y]`, run in the page. It includes the transform and the pane's
 * scroll, so it is what a shape drawn at the origin shows.
 */
export const cameraExpression = `(() => {
  const matrix = document.querySelector("[data-viewport]").getScreenCTM();

  return [matrix.a, matrix.e, matrix.f];
})()`;

/** The world's `[scale, x, y]` in window pixels, see `cameraExpression`. */
export const cameraOf = (page: Page) =>
  inPage<[number, number, number]>(page, cameraExpression);

/**
 * Waits up to `timeout` ms until the pan or zoom differs from `previous`, as
 * `cameraOf` read it, and says whether it did.
 */
export const cameraChangedWithin = (
  page: Page,
  previous: ReadonlyArray<number>,
  timeout: number
) =>
  Effect.promise(() =>
    page
      .waitForFunction(
        `${cameraExpression}.some((value, index) => value !== [${Arr.join(Arr.map(previous, String), ",")}][index])`,
        undefined,
        { timeout }
      )
      .then(() => true)
      .catch(() => false)
  );

/** Waits until the pan or zoom differs from `previous`, as `cameraOf` read it. */
export const waitForCameraChange = Effect.fnUntraced(function* (
  page: Page,
  previous: ReadonlyArray<number>
) {
  const changed = yield* cameraChangedWithin(page, previous, 5000);

  assert.isTrue(changed, "the pan or zoom never changed");
});

/**
 * Waits until the zoom passes `test`, such as `> 2`. Input reaches the page
 * asynchronously, so a test waits for the new state instead of reading once.
 */
export const waitForScale = (page: Page, test: string) =>
  Effect.promise(() =>
    page.waitForFunction(`${scaleExpression} ${test}`, undefined, {
      timeout: 5000,
    })
  );

/**
 * A point on screen where a segment of hop `id` is the topmost element, so a
 * press there lands on the hop. In the Iso view a segment can run under a
 * box, so the points along every segment are tried until one is not covered.
 */
export const pointOnHop = (page: Page, id: string) =>
  inPage<{ x: number; y: number } | null>(
    page,
    `((id) => {
      const segments = document.querySelectorAll(
        '[data-route-segment][data-hop-id="' + id + '"]'
      );

      for (const segment of segments) {
        const length = segment.getTotalLength();

        for (let step = 0; step < 40; step += 1) {
          const along = 0.5 + (step % 2 === 0 ? 1 : -1) * Math.ceil(step / 2) * 0.0125;
          const at = segment.getPointAtLength(length * Math.min(Math.max(along, 0.02), 0.98));
          const m = segment.getScreenCTM();
          const x = m.a * at.x + m.c * at.y + m.e;
          const y = m.b * at.x + m.d * at.y + m.f;

          if (document.elementFromPoint(x, y) === segment) {
            return { x, y };
          }
        }
      }

      return null;
    })(${literal(id)})`
  );

/** The names of the tools the page has registered through WebMCP. */
export const toolsOf = (page: Page) =>
  inPage<Array<{ description: string; name: string }>>(
    page,
    `document.modelContext.getTools().then((tools) => tools.map(({ description, name }) => ({ description, name })))`
  );

const decodeJson = <S extends Schema.Top>(schema: S) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(schema));

/** What an agent passes a tool: JSON values. */
export type ToolInput = Readonly<
  Record<string, string | number | null | ReadonlyArray<string>>
>;

/**
 * Calls the page tool `name` as an agent would, with `input`, and decodes
 * the JSON it returns with `schema`.
 */
export const callToolWith = <S extends Schema.Top>(
  page: Page,
  call: { readonly input: ToolInput; readonly name: string },
  schema: S
) => {
  const input = JSON.stringify(call.input);

  return inPage<string>(
    page,
    `document.modelContext.getTools().then((tools) => document.modelContext.executeTool(tools.find((tool) => tool.name === ${literal(call.name)}), ${input}))`
  ).pipe(Effect.flatMap(decodeJson(schema)), Effect.orDie);
};

/** Calls the page tool `name` with no input, as `callToolWith` does. */
export const callTool = <S extends Schema.Top>(
  page: Page,
  name: string,
  schema: S
) => callToolWith(page, { input: {}, name }, schema);
