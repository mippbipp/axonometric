/* oxlint-disable perfectionist/sort-objects -- schema field order sets encoded JSON key order, so it stays as written */
import {
  cachedRoutesOf,
  cachedSceneOf,
  fittedViewOf,
  GridPoint,
  Layout,
  MapData,
  Placement,
  scenesDrawnBy,
} from "@axonometric/contracts";
import type { DrawnScene, HopRoute, ScenesDrawn } from "@axonometric/contracts";
import { Array as Arr, Effect, Fiber, Result, Schema } from "effect";

import { fitExtraPoints, noFitExtras } from "./fit-extras.ts";

const CanvasSize = Schema.Struct({
  width: Schema.Finite,
  height: Schema.Finite,
});

const FitNotes = Schema.Struct({
  hops: Schema.Array(Schema.String),
  spots: Schema.Array(GridPoint),
  structures: Schema.Array(Schema.String),
});

const FitExtrasSchema = Schema.Struct({
  candidate: Schema.NullOr(Placement),
  notes: Schema.NullOr(FitNotes),
});

const FitWant = Schema.Struct({
  extras: FitExtrasSchema,
  fitTo: Schema.Array(Schema.String),
  size: CanvasSize,
});

export const SceneWant = Schema.Struct({
  view: Schema.Literals(["iso", "plan"]),
  labelFirst: Schema.Array(Schema.String),
  labelled: Schema.NullOr(Schema.Array(Schema.String)),
  zoom: Schema.Finite,
  fit: Schema.NullOr(FitWant),
});

export type SceneWant = typeof SceneWant.Type;

export const SceneAsk = Schema.Struct({
  kind: Schema.Literal("scene ask"),
  ask: Schema.Int,
  data: MapData,
  layout: Layout,
  revealed: Schema.Array(Schema.String),
  wants: Schema.Array(SceneWant),
});

export type SceneAsk = typeof SceneAsk.Type;

export interface SceneAnswer {
  readonly ask: number;
  readonly done: boolean;
  readonly drawn: ReadonlyArray<DrawnScene>;
  readonly fitted: boolean;
  readonly kind: "scene answer";
  readonly routes: Readonly<Record<string, HopRoute>>;
}

const SceneAnswerShape = Schema.Struct({
  kind: Schema.Literal("scene answer"),
  ask: Schema.Int,
  done: Schema.Boolean,
  fitted: Schema.Boolean,
  drawn: Schema.Array(Schema.Unknown),
  routes: Schema.Record(Schema.String, Schema.Unknown),
});

const decodeShape = Schema.decodeUnknownResult(SceneAnswerShape);

export const readSceneAnswer = (message: unknown): SceneAnswer | undefined => {
  const decoded = decodeShape(message);

  return Result.isSuccess(decoded) ? (message as SceneAnswer) : undefined;
};

const drawWant = (
  {
    data,
    layout,
    revealed,
  }: Pick<SceneAsk, "data" | "layout"> & {
    readonly revealed: ReadonlySet<string>;
  },
  want: SceneWant
): ScenesDrawn<number | undefined> => {
  const labelled = want.labelled === null ? undefined : new Set(want.labelled);
  const extras = want.fit?.extras ?? noFitExtras;

  return scenesDrawnBy((): number | undefined => {
    const fitted =
      want.fit === null
        ? undefined
        : fittedViewOf({
            chapter: { plays: want.labelFirst, revealed },
            extra: (scene) => fitExtraPoints(scene, extras),
            fitTo: new Set(want.fit.fitTo),
            labelled,
            size: want.fit.size,
            state: { data, layout },
            view: want.view,
          });

    cachedSceneOf({
      data,
      labelFirst: want.labelFirst,
      labelled,
      layout,
      revealed,
      view: want.view,
      zoom: want.zoom,
    });

    return fitted?.textZoom;
  });
};

const drawAsk = Effect.fnUntraced(function* (
  ask: SceneAsk,
  answer: (found: SceneAnswer) => void
) {
  const map = { ...ask, revealed: new Set(ask.revealed) };
  const routes = cachedRoutesOf(map);
  const [first, ...rest] = ask.wants;
  const fits = Arr.filter(rest, ({ fit }) => fit !== null);
  const later = Arr.filter(rest, ({ fit }) => fit === null);
  const zooms = new Set(Arr.map(ask.wants, ({ zoom }) => zoom));

  const send = (
    drawn: ReadonlyArray<DrawnScene>,
    fitted: boolean,
    done: boolean
  ) => {
    answer({ kind: "scene answer", ask: ask.ask, done, fitted, drawn, routes });
  };

  if (first !== undefined) {
    send(drawWant(map, first).drawn, fits.length === 0, rest.length === 0);
    yield* Effect.yieldNow;
  }

  for (const want of fits) {
    const { drawn, value: settled } = drawWant(map, want);
    const atSettled =
      settled === undefined || zooms.has(settled)
        ? []
        : drawWant(map, { ...want, fit: null, zoom: settled }).drawn;

    if (settled !== undefined) {
      zooms.add(settled);
    }

    send([...drawn, ...atSettled], true, later.length === 0);
    yield* Effect.yieldNow;
  }

  const jobs = Arr.flatMap(later, (want) =>
    Arr.map([...zooms], (zoom) => ({ ...want, zoom }))
  );

  for (const [index, want] of jobs.entries()) {
    send(drawWant(map, want).drawn, true, index === jobs.length - 1);
    yield* Effect.yieldNow;
  }
});

interface Drawing {
  drawing: Fiber.Fiber<void> | undefined;
}

export const sceneDrawer = (answer: (found: SceneAnswer) => void) => {
  const held: Drawing = { drawing: undefined };

  const stop = () => {
    if (held.drawing !== undefined) {
      Effect.runFork(Fiber.interrupt(held.drawing));
      held.drawing = undefined;
    }
  };

  return {
    ask: (ask: SceneAsk) => {
      stop();
      held.drawing = Effect.runFork(drawAsk(ask, answer));
    },
    close: stop,
  };
};
