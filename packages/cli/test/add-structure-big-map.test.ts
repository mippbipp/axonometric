import {
  defaultSpotFor,
  Layout,
  MapData,
  NoteAdd,
  proposalProblems,
} from "@axonometric/contracts";
import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect, Option, Result, Schedule, Schema } from "effect";
import type { Page } from "playwright";

import {
  choose,
  click,
  goToChapterPaused,
  inPage,
  openUrl,
  showView,
  waitFor,
  waitTimeout,
} from "./browser.ts";
import { pipelineMap, shapesMap } from "./fixtures.ts";
import type { HomeFiles } from "./harness.ts";
import { makeHome, mapIn, readProposals, startServe } from "./harness.ts";
import { post } from "./revisions.ts";

const factor = 5;

const floorMillis = 250;

const keys = "cache";

const timeKeys = `
globalThis.keyFrames = [];
addEventListener("keydown", () => {
  const at = performance.now();
  globalThis.keyFrames.push(
    new Promise((done) => requestAnimationFrame(() => done(performance.now() - at)))
  );
}, { capture: true });
`;

const recordSettles = `
globalThis.settledFor = [];
new MutationObserver(() => {
  const hint = document.querySelector("[data-add-hint]");
  const finding = hint !== null && hint.hasAttribute("data-finding");
  if (globalThis.wasFinding === true && !finding && hint !== null) {
    globalThis.settledFor.push(document.querySelector('[data-add="name"]').value);
  }
  globalThis.wasFinding = finding;
}).observe(document, { attributes: true, childList: true, subtree: true });
`;

const holdSpots = `
globalThis.holdSpots = false;
globalThis.heldSpots = [];
const HoldingWorker = globalThis.Worker;
globalThis.Worker = class extends HoldingWorker {
  constructor(url, options) {
    super(url, options);
    if (options?.name === "add form check") {
      this.addEventListener("message", (event) => {
        if (globalThis.holdSpots && event.data?.kind === "spot") {
          event.stopImmediatePropagation();
          globalThis.heldSpots.push({ data: event.data, worker: this });
        }
      });
    }
  }
};
globalThis.releaseSpots = () => {
  globalThis.holdSpots = false;
  for (const { data, worker } of globalThis.heldSpots.splice(0)) {
    worker.dispatchEvent(new MessageEvent("message", { data }));
  }
};
`;

const noWorkers = "delete globalThis.Worker;";

const recordAnswers = `
globalThis.draftAnswers = [];
const PageWorker = globalThis.Worker;
globalThis.Worker = class extends PageWorker {
  constructor(url, options) {
    super(url, options);
    if (options?.name === "add form check") {
      this.addEventListener("message", () => {
        globalThis.draftAnswers.push(performance.now());
      });
    }
  }
};
`;

const recordCancel = `
addEventListener("click", (event) => {
  if (event.target instanceof Element && event.target.closest('[data-add="cancel"]') !== null) {
    globalThis.cancelledAt = performance.now();
  }
}, { capture: true });
`;

const farSpotNote = Schema.encodeEffect(Schema.fromJsonString(NoteAdd))({
  baseFileRevision: 0,
  id: "n-far",
  target: { kind: "spot", x: 150, y: 100 },
  text: "Far away",
}).pipe(Effect.orDie);

const proposeTaskMillis = 200;

const TraceEvent = Schema.Struct({
  args: Schema.optionalKey(Schema.Unknown),
  dur: Schema.optionalKey(Schema.Finite),
  name: Schema.String,
  ph: Schema.String,
  pid: Schema.Finite,
  tdur: Schema.optionalKey(Schema.Finite),
  tid: Schema.Finite,
});

const Trace = Schema.Struct({ traceEvents: Schema.Array(TraceEvent) });

const decodeTrace = Schema.decodeUnknownEffect(Schema.fromJsonString(Trace));

const TracedFrame = Schema.Struct({ processId: Schema.Finite });

const TracingStarted = Schema.Struct({
  data: Schema.Struct({ frames: Schema.Tuple([TracedFrame]) }),
});

const isTracedPage = Schema.is(TracingStarted);

const isThreadName = Schema.is(Schema.Struct({ name: Schema.String }));

const mainThreadCpu = Effect.fnUntraced(function* <A, E, R>(
  page: Page,
  effect: Effect.Effect<A, E, R>
) {
  const browser = page.context().browser();

  if (browser === null) {
    return yield* Effect.die("the page has no browser to trace");
  }

  yield* Effect.promise(() =>
    browser.startTracing(page, {
      categories: ["disabled-by-default-devtools.timeline"],
    })
  );
  // The file's tests share the browser, and it traces one page at a time.
  yield* effect.pipe(
    Effect.onError(() =>
      Effect.tryPromise({
        catch: () => "tracing had stopped",
        try: () => browser.stopTracing(),
      }).pipe(Effect.ignore)
    )
  );

  const traced = yield* Effect.promise(() => browser.stopTracing());
  const { traceEvents } = yield* decodeTrace(traced.toString("utf8"));

  const pid = Arr.findFirst(traceEvents, ({ args, name }) =>
    name === "TracingStartedInBrowser" && isTracedPage(args)
      ? Option.some(args.data.frames[0].processId)
      : Option.none()
  ).pipe(Option.getOrThrow);

  const tid = Arr.findFirst(traceEvents, (event) =>
    event.ph === "M" &&
    event.pid === pid &&
    isThreadName(event.args) &&
    event.args.name === "CrRendererMain"
      ? Option.some(event.tid)
      : Option.none()
  ).pipe(Option.getOrThrow);

  return Arr.filterMap(traceEvents, (event) =>
    event.name === "RunTask" &&
    event.pid === pid &&
    event.tid === tid &&
    event.tdur !== undefined
      ? Result.succeed(event.tdur / 1000)
      : Result.failVoid
  );
}, Effect.orDie);

const afterCancel = "10 seconds";

const searchStopGrace = "1 second";

const traceWindow = "9 seconds";

const searchTaskMillis = 20;

const searchCpuMillis = 200;

const cancelMidSearch = Effect.fnUntraced(function* (page: Page) {
  yield* openForm(page, shapes);
  yield* settled(page);
  yield* Effect.promise(() =>
    page.locator('[data-add="name"]').fill(typedName)
  );
  yield* Effect.sleep("1 second");

  const finding = yield* inPage<boolean>(
    page,
    `document.querySelector("[data-add-hint][data-finding]") !== null`
  );

  assert.isTrue(finding, "the search was still running at Cancel");
  yield* click(page, '[data-add="cancel"]');
  yield* Effect.promise(() =>
    page
      .locator("[data-add-structure]")
      .waitFor({ state: "detached", timeout: 15_000 })
  );
});

interface Served {
  readonly chapter: string | undefined;
  readonly files: Effect.Effect<HomeFiles>;
  readonly folder: string;
}

const pipeline: Served = {
  chapter: "c-all",
  files: pipelineMap,
  folder: "flake-pipeline",
};

const shapes: Served = {
  chapter: undefined,
  files: shapesMap,
  folder: "shapes",
};

const served = (map: Served, initScript: string) =>
  Effect.gen(function* () {
    const files = yield* map.files;
    const root = yield* makeHome(files);
    const { home } = mapIn(root, map.folder);
    const serve = yield* startServe(home, ["--port", "0"]);
    const { errors, page } = yield* openUrl(serve.url, { initScript });

    yield* Effect.promise(() =>
      page.setViewportSize({ height: 900, width: 1600 })
    );

    return { errors, home, page, url: serve.url };
  }).pipe(Effect.provide(NodeServices.layer));

const decodeData = Schema.decodeUnknownEffect(
  Schema.Struct({ default: MapData })
);

const decodeLayout = Schema.decodeUnknownEffect(
  Schema.Struct({ default: Layout })
);

const stateOf = Effect.fnUntraced(function* (map: Served) {
  const folder = new URL(`fixtures/${map.folder}/map/`, import.meta.url);

  const dataModule: unknown = yield* Effect.promise(
    () => import(new URL("data.mjs", folder).href)
  );
  const { default: data } = yield* decodeData(dataModule);

  const layoutModule: unknown = yield* Effect.promise(
    () =>
      import(new URL("layout.json", folder).href, {
        with: { type: "json" },
      })
  );
  const { default: layout } = yield* decodeLayout(layoutModule);

  return { data, layout };
}, Effect.orDie);

const openForm = Effect.fnUntraced(function* (page: Page, map: Served) {
  if (map.chapter !== undefined) {
    yield* goToChapterPaused(page, map.chapter);
  }

  yield* click(page, '[data-control="add-structure"]');
  yield* waitFor(page, "[data-add-structure]");
});

const settled = (page: Page) =>
  Effect.promise(() =>
    page
      .locator(
        "[data-add-structure]:not([data-checking]) [data-add-hint]:not([data-finding])"
      )
      .waitFor({ timeout: 120_000 })
  );

const shownSpot = Effect.fnUntraced(function* (page: Page) {
  const x = yield* Effect.promise(() =>
    page.locator('[data-add="x"]').inputValue()
  );
  const y = yield* Effect.promise(() =>
    page.locator('[data-add="y"]').inputValue()
  );

  return { x: Number(x), y: Number(y) };
});

const expectedFor = Effect.fnUntraced(function* (map: Served, name: string) {
  const { data, layout } = yield* stateOf(map);
  const group = data.groups[0]?.id ?? "";
  const { spot } = defaultSpotFor({ data, group, layout, name, shape: "box" });

  const problems = proposalProblems({
    before: { data, layout },
    items: [
      {
        change: {
          action: "add",
          at: spot,
          structure: {
            group,
            id: "draft-structure",
            name,
            shape: "box",
            status: "planned",
          },
        },
        id: "preview",
        kind: "structure",
      },
    ],
  });

  return {
    spot: { x: spot.x, y: spot.y },
    warnings: Arr.map(problems, ({ problem }) => problem.message),
  };
});

const firstLetter = "B";

const rest = "uild cache";

const typedName = `${firstLetter}${rest}`;

const shown = Effect.fnUntraced(function* (page: Page) {
  const spot = yield* shownSpot(page);

  const warnings = yield* inPage<ReadonlyArray<string>>(
    page,
    `[...document.querySelectorAll("[data-drag-warning] [data-warning-message]")].map((item) => item.textContent)`
  );

  return { spot, warnings };
});

const slowestKey = Effect.fnUntraced(function* (page: Page, selector: string) {
  const field = page.locator(selector);

  yield* Effect.promise(() => field.click());
  yield* inPage(page, "globalThis.keyFrames.splice(0).length");
  yield* Effect.promise(() => page.keyboard.type(keys, { delay: 80 }));

  const times = yield* inPage<ReadonlyArray<number>>(
    page,
    "Promise.all(globalThis.keyFrames.splice(0))"
  );

  const typed = yield* Effect.promise(() => field.inputValue());

  assert.strictEqual(typed, keys, selector);
  assert.lengthOf(times, keys.length, selector);

  return Arr.reduce(times, 0, Math.max);
});

describe("the add form on a big map", () => {
  it.live(
    "keeps painting every keystroke of a new structure's name",
    () =>
      Effect.gen(function* () {
        const { errors, page } = yield* served(pipeline, timeKeys);

        yield* goToChapterPaused(page, "c-all");
        yield* click(page, '[data-tab="flows"]');
        yield* waitFor(page, "[data-flows-tab]");

        const baseline = yield* slowestKey(page, "[data-new-flow-name]");

        yield* click(page, '[data-control="add-structure"]');
        yield* waitFor(page, "[data-add-structure]");
        yield* settled(page);

        const slowest = yield* slowestKey(page, '[data-add="name"]');
        const allowed = baseline * factor + floorMillis;

        assert.isAtMost(
          slowest,
          allowed,
          `a keystroke held the page for ${Math.round(slowest)} ms, where the Flows tab's name field took ${Math.round(baseline)} ms`
        );
        assert.deepStrictEqual(errors, []);
      }).pipe(Effect.provide(NodeServices.layer)),
    240_000
  );

  it.live(
    "shows the spot for the name as typed, never for a name typed over, with workers or without",
    () =>
      Effect.gen(function* () {
        const wanted = yield* expectedFor(shapes, typedName);

        const typing = yield* served(shapes, recordSettles);
        const name = typing.page.locator('[data-add="name"]');

        yield* openForm(typing.page, shapes);
        yield* settled(typing.page);
        yield* inPage(typing.page, "globalThis.settledFor.splice(0).length");
        yield* Effect.promise(() => name.click());
        yield* Effect.promise(() => typing.page.keyboard.type(firstLetter));
        yield* Effect.sleep("300 millis");
        yield* Effect.promise(() =>
          typing.page.keyboard.type(rest, { delay: 40 })
        );
        yield* settled(typing.page);

        const settledFor = yield* inPage<ReadonlyArray<string>>(
          typing.page,
          "globalThis.settledFor"
        );

        assert.deepStrictEqual(settledFor, [typedName]);

        const typed = yield* shown(typing.page);

        assert.deepStrictEqual(typed, wanted, "with workers");

        const proposeDisabled = yield* Effect.promise(() =>
          typing.page.locator('[data-add="submit"]').isDisabled()
        );

        assert.isFalse(proposeDisabled);
        assert.deepStrictEqual(typing.errors, []);

        const workerless = yield* served(shapes, noWorkers);

        yield* openForm(workerless.page, shapes);
        yield* Effect.promise(() =>
          workerless.page.locator('[data-add="name"]').fill(typedName)
        );
        yield* settled(workerless.page);

        const filled = yield* shown(workerless.page);

        assert.deepStrictEqual(filled, wanted, "with no workers");
        assert.deepStrictEqual(workerless.errors, []);
      }).pipe(Effect.provide(NodeServices.layer)),
    240_000
  );

  it.live(
    "keeps the x and y typed over a spot that arrives while they are being typed, and sends them",
    () =>
      Effect.gen(function* () {
        const { errors, home, page } = yield* served(shapes, holdSpots);

        yield* openForm(page, shapes);
        yield* settled(page);

        const typeDuringAnswer = Effect.fnUntraced(function* (
          axis: "x" | "y",
          digits: string
        ) {
          const field = page.locator(`[data-add="${axis}"]`);

          yield* inPage(page, "globalThis.holdSpots = true");
          yield* choose(page, '[data-add="group"]', "outside");
          yield* Effect.promise(() =>
            page.waitForFunction("globalThis.heldSpots.length > 0", undefined, {
              timeout: 60_000,
            })
          );
          yield* Effect.promise(() => field.click());
          yield* Effect.promise(() => page.keyboard.press("ControlOrMeta+a"));
          yield* inPage(page, "globalThis.releaseSpots()");
          yield* Effect.promise(() =>
            page
              .locator("[data-add-hint]:not([data-finding])")
              .waitFor(waitTimeout)
          );
          yield* Effect.promise(() => page.keyboard.type(digits));
          yield* Effect.promise(() => field.blur());
          yield* settled(page);
        });

        yield* typeDuringAnswer("x", "14");

        const typedX = yield* shownSpot(page);

        assert.strictEqual(typedX.x, 14, "x typed during the answer");
        yield* click(page, '[data-add="cancel"]');
        yield* openForm(page, shapes);
        yield* settled(page);
        yield* typeDuringAnswer("y", "7");

        const typedY = yield* shownSpot(page);

        assert.strictEqual(typedY.y, 7, "y typed during the answer");
        yield* Effect.promise(() => page.locator('[data-add="x"]').fill("14"));
        yield* Effect.promise(() =>
          page.locator('[data-add="name"]').fill(typedName)
        );
        yield* settled(page);
        yield* settled(page);

        const spot = yield* shownSpot(page);

        assert.deepStrictEqual(spot, { x: 14, y: 7 });
        yield* click(page, '[data-add="submit"]');

        const saved = yield* readProposals(home).pipe(
          Effect.map(({ structures }) => structures?.[0]),
          Effect.filterOrFail(
            (first) => first !== undefined,
            () => "proposals.json never held the structure"
          ),
          Effect.retry({ schedule: Schedule.spaced("100 millis"), times: 100 }),
          Effect.orDie
        );

        assert.strictEqual(saved?.change.action, "add");

        if (saved?.change.action === "add") {
          assert.deepStrictEqual(saved.change.at, { d: 2, w: 2, x: 14, y: 7 });
        }

        assert.deepStrictEqual(errors, []);
      }).pipe(Effect.provide(NodeServices.layer)),
    240_000
  );

  it.live(
    "keeps Propose where it is while the form's check runs and when it finishes",
    () =>
      Effect.gen(function* () {
        const { errors, page } = yield* served(shapes, "");

        yield* openForm(page, shapes);
        yield* settled(page);

        yield* inPage(
          page,
          `(() => {
            globalThis.proposeAt = [];
            const step = () => {
              const box = document.querySelector('[data-add="submit"]')?.getBoundingClientRect();
              const form = document.querySelector("[data-add-structure]");
              const busy = form === null || form.hasAttribute("data-checking")
                || document.querySelector("[data-add-hint][data-finding]") !== null;
              globalThis.proposeAt.push({ busy, top: box?.top ?? null });
              requestAnimationFrame(step);
            };
            requestAnimationFrame(step);
          })()`
        );
        yield* Effect.promise(() =>
          page.locator('[data-add="name"]').fill(typedName)
        );
        yield* Effect.sleep("500 millis");

        const during = yield* inPage<boolean>(
          page,
          `document.querySelector("[data-add-hint][data-finding]") !== null`
        );

        assert.isTrue(during, "the search was still running");
        yield* settled(page);
        yield* Effect.sleep("500 millis");

        const frames = yield* inPage<
          ReadonlyArray<{ busy: boolean; top: number | null }>
        >(page, "globalThis.proposeAt");

        const tops = Arr.dedupe(Arr.map(frames, ({ top }) => top));
        const busyFrames = Arr.filter(frames, ({ busy }) => busy);

        assert.isAbove(busyFrames.length, 10, "frames while the check ran");
        assert.deepStrictEqual(tops, [tops[0]], "Propose's top across frames");
        assert.deepStrictEqual(errors, []);
      }).pipe(Effect.provide(NodeServices.layer)),
    240_000
  );

  for (const { label, note, switchView } of [
    { label: "", note: false, switchView: false },
    { label: ", with a far spot note", note: true, switchView: false },
    {
      label: ", switching views meanwhile",
      note: false,
      switchView: true,
    },
  ]) {
    it.live(
      `keeps the page responding after Propose, and draws the new structure${label}`,
      () =>
        Effect.gen(function* () {
          const { errors, page, url } = yield* served(pipeline, "");

          if (note) {
            const body = yield* farSpotNote;
            const sent = yield* post(url, "/api/notes", body);

            assert.strictEqual(sent.status, 200, sent.body);
          }

          yield* openForm(page, pipeline);

          if (note) {
            yield* waitFor(page, '[data-note-marker^="spot:"]');
          }

          yield* settled(page);
          yield* Effect.promise(() =>
            page.locator('[data-add="name"]').fill(typedName)
          );
          yield* settled(page);

          if (switchView) {
            yield* showView(page, "plan");
            yield* Effect.sleep("4 seconds");
            yield* showView(page, "iso");
            yield* Effect.sleep("4 seconds");
          }

          const tasks = yield* mainThreadCpu(
            page,
            Effect.gen(function* () {
              yield* click(page, '[data-add="submit"]');

              if (switchView) {
                yield* Effect.sleep("150 millis");
                yield* showView(page, "plan");
              }

              yield* Effect.promise(() =>
                page
                  .locator("[data-add-structure]")
                  .waitFor({ state: "detached", timeout: 60_000 })
              );
              yield* Effect.promise(() =>
                page
                  .locator('[data-map-layer] [data-structure^="build-cache-"]')
                  .waitFor(waitTimeout)
              );
              yield* Effect.sleep("4 seconds");
            })
          );

          assert.isNotEmpty(tasks, "the trace's main-thread tasks");
          assert.isAtMost(
            Math.round(Math.max(...tasks)),
            proposeTaskMillis,
            "the most CPU time a task took after Propose, in ms"
          );
          assert.deepStrictEqual(errors, []);
        }).pipe(Effect.provide(NodeServices.layer)),
      240_000
    );
  }

  it.live(
    "stops finding a spot once the form is cancelled, in a worker",
    () =>
      Effect.gen(function* () {
        const { errors, page } = yield* served(
          shapes,
          `${recordAnswers}${recordCancel}`
        );

        yield* cancelMidSearch(page);
        yield* Effect.sleep(afterCancel);

        const late = yield* inPage<ReadonlyArray<number>>(
          page,
          "globalThis.draftAnswers.filter((at) => at > globalThis.cancelledAt)"
        );

        assert.deepStrictEqual(late, [], "the worker answered after Cancel");
        assert.deepStrictEqual(errors, []);
      }).pipe(Effect.provide(NodeServices.layer)),
    240_000
  );

  it.live(
    "stops finding a spot once the form is cancelled, on a page with no workers",
    () =>
      Effect.gen(function* () {
        const { errors, page } = yield* served(shapes, noWorkers);

        yield* cancelMidSearch(page);
        yield* Effect.sleep(searchStopGrace);

        const tasks = yield* mainThreadCpu(page, Effect.sleep(traceWindow));

        const searching = Arr.filter(tasks, (task) => task >= searchTaskMillis);

        assert.isNotEmpty(tasks, "the trace's main-thread tasks");
        assert.isAtMost(
          Math.round(Arr.reduce(searching, 0, (sum, task) => sum + task)),
          searchCpuMillis,
          `the CPU time after Cancel in tasks of ${searchTaskMillis} ms or more`
        );
        assert.deepStrictEqual(errors, []);
      }).pipe(Effect.provide(NodeServices.layer)),
    240_000
  );
});
