import { pathToFileURL } from "node:url";

import { editStorage } from "@axonometric/contracts";
import { assert } from "@effect/vitest";
import {
  Array as Arr,
  Effect,
  Record,
  Schedule,
  Schema,
  String as Str,
} from "effect";
import { chromium } from "playwright";
import type { Browser, Page } from "playwright";

let browser: Promise<Browser> | undefined;

export const closeBrowser = () => {
  const launched = browser;

  browser = undefined;

  return launched?.then((open) => open.close());
};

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

export class GotoFailed extends Schema.TaggedError<
  GotoFailed,
  { readonly brand: unique symbol }
>()("GotoFailed", { message: Schema.String }) {}

// Windows CI runners now and then fail page.goto with WSAENOBUFS. The
// cause is not known yet (#308).
const noBufferSpace = "page.goto: net::ERR_NO_BUFFER_SPACE ";

const gotoRetries = 2;

const gotoRetryGap = "1 second";

export const goTo = Effect.fnUntraced(function* (
  page: Pick<Page, "goto">,
  url: string,
  beforeEachTry: () => void = () => {}
) {
  return yield* Effect.tryPromise({
    catch: (cause) =>
      GotoFailed.make({
        message: cause instanceof Error ? cause.message : String(cause),
      }),
    try: () => {
      beforeEachTry();

      return page.goto(url);
    },
  }).pipe(
    Effect.retry({
      schedule: Schedule.spaced(gotoRetryGap),
      times: gotoRetries,
      while: ({ message }) => Str.startsWith(noBufferSpace)(message),
    })
  );
});

export const openUrl = Effect.fnUntraced(function* (
  url: string,
  options?: {
    readonly edit?: boolean;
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

  yield* goTo(page, url, () => {
    requests.splice(0);
    errors.splice(0);
  }).pipe(Effect.orDie);

  yield* Effect.promise(() =>
    page.locator("[data-structure]").first().waitFor({ state: "attached" })
  );

  return { errors, page, requests };
});

export const openPage = (file: string) => openUrl(pathToFileURL(file).href);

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

export const literal = (value: string | null) => JSON.stringify(value);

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

export const waitTimeout = { timeout: 15_000 };

export type View = "iso" | "plan";

export const inPage = <A>(page: Page, expression: string) =>
  Effect.promise(() => page.evaluate<A>(expression));

export const waitFor = (page: Page, selector: string) =>
  Effect.promise(() => page.locator(selector).first().waitFor(waitTimeout));

export const waitForAllWarnings = (page: Page) =>
  Effect.promise(() =>
    page
      .locator(
        "[data-drag-warnings]:has([data-drag-warning]) [data-drag-warnings-heading]:not([data-checking])"
      )
      .first()
      .waitFor(waitTimeout)
  );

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

export const waitGone = (page: Page, selector: string) =>
  Effect.promise(() =>
    page
      .locator(selector)
      .first()
      .waitFor({ state: "detached", ...waitTimeout })
  );

export const click = (page: Page, selector: string) =>
  Effect.promise(() => page.locator(selector).click());

export const choose = (page: Page, selector: string, choice: string) =>
  click(page, selector).pipe(
    Effect.andThen(click(page, `[role="option"][data-choice="${choice}"]`))
  );

export const press = (page: Page, key: string) =>
  Effect.promise(() => page.keyboard.press(key));

export const count = (page: Page, selector: string) =>
  Effect.promise(() => page.locator(selector).count());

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

export const textOf = (page: Page, selector: string) =>
  Effect.promise(() =>
    page
      .locator(selector)
      .first()
      .textContent()
      .then((text) => text ?? "")
  );

export const attributeOf = (page: Page, selector: string, name: string) =>
  Effect.promise(() => page.locator(selector).first().getAttribute(name));

export const assertCount = Effect.fnUntraced(function* (
  page: Page,
  selector: string,
  expected: number
) {
  const found = yield* count(page, selector);

  assert.strictEqual(found, expected);
});

export const assertTextIncludes = Effect.fnUntraced(function* (
  page: Page,
  selector: string,
  expected: string
) {
  const text = yield* textOf(page, selector);

  assert.include(text, expected);
});

export const assertAttribute = Effect.fnUntraced(function* (
  page: Page,
  target: { readonly name: string; readonly selector: string },
  expected: string | null
) {
  const found = yield* attributeOf(page, target.selector, target.name);

  assert.strictEqual(found, expected);
});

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

export const strokeOf = (page: Page, selector: string) =>
  inPage<string>(
    page,
    `getComputedStyle(document.querySelector(${literal(selector)})).stroke`
  );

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

export const goToChapter = Effect.fnUntraced(function* (
  page: Page,
  id: string
) {
  yield* click(page, `[data-chapter-rail] button[data-chapter="${id}"]`);
  yield* waitFor(page, `[data-walkthrough][data-chapter="${id}"]`);
});

export const goToChapterPaused = Effect.fnUntraced(function* (
  page: Page,
  id: string
) {
  yield* goToChapter(page, id);
  yield* click(page, '[data-playback-controls] [data-control="pause"]');
});

export const showView = Effect.fnUntraced(function* (page: Page, view: View) {
  yield* click(page, `[data-view-toggle] [data-view="${view}"]`);
  yield* waitFor(page, `[data-walkthrough][data-view="${view}"]`);
});

export const showViewFitted = Effect.fnUntraced(function* (
  page: Page,
  view: View
) {
  yield* showView(page, view);
  yield* press(page, "0");
});

export const unitOnScreen = Effect.fnUntraced(function* (
  page: Page,
  view: View
) {
  const scale = yield* attributeOf(page, "svg[data-scale]", "data-scale");

  return (view === "plan" ? 60 : Math.hypot(36, 18)) * Number(scale);
});

export const scaleExpression =
  'Number(document.querySelector("svg[data-scale]").dataset.scale)';

export const scaleOf = (page: Page) => inPage<number>(page, scaleExpression);

export const cameraExpression = `(() => {
  const matrix = document.querySelector("[data-viewport]").getScreenCTM();

  return [matrix.a, matrix.e, matrix.f];
})()`;

export const cameraOf = (page: Page) =>
  inPage<[number, number, number]>(page, cameraExpression);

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

export const waitForCameraChange = Effect.fnUntraced(function* (
  page: Page,
  previous: ReadonlyArray<number>
) {
  const changed = yield* cameraChangedWithin(page, previous, 5000);

  assert.isTrue(changed, "the pan or zoom never changed");
});

export const waitForScale = (page: Page, test: string) =>
  Effect.promise(() =>
    page.waitForFunction(`${scaleExpression} ${test}`, undefined, {
      timeout: 5000,
    })
  );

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

export const toolsOf = (page: Page) =>
  inPage<Array<{ description: string; name: string }>>(
    page,
    `document.modelContext.getTools().then((tools) => tools.map(({ description, name }) => ({ description, name })))`
  );

const decodeJson = <S extends Schema.Top>(schema: S) =>
  Schema.decodeUnknownEffect(Schema.fromJsonString(schema));

export type ToolInput = Readonly<
  Record<string, string | number | null | ReadonlyArray<string>>
>;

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

export const callTool = <S extends Schema.Top>(
  page: Page,
  name: string,
  schema: S
) => callToolWith(page, { input: {}, name }, schema);
