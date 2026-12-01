import {
  knownSceneOf,
  rememberScenes,
  sameContent,
} from "@axonometric/contracts";
import type { CanvasSize, MapState, View } from "@axonometric/contracts";
import { Array as Arr } from "effect";
import {
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
  useSyncExternalStore,
} from "react";

import CheckWorker from "./check.worker.ts?worker&inline";
import type { FitExtras } from "./fit-extras.ts";
import { readSceneAnswer } from "./scene-draw.ts";
import type { SceneAnswer, SceneAsk, SceneWant } from "./scene-draw.ts";

export interface Drawable {
  readonly revealed: ReadonlySet<string>;
  readonly state: MapState;
}

export interface DrawnAs {
  readonly labelFirst: ReadonlyArray<string> | undefined;
  readonly labelled: ReadonlySet<string> | undefined;
  readonly later: ReadonlyArray<ReadonlySet<string> | undefined>;
  readonly view: View;
  readonly zoom: number;
}

export interface DrawnMap extends Drawable {
  readonly fitKey: string;
  readonly warm: boolean;
}

interface Shown extends Drawable {
  readonly fitKey: string;
}

interface Progress {
  readonly done: boolean;
  readonly fitted: boolean;
  readonly map: Drawable;
  readonly wants: string;
}

const wantsKeyOf = (wants: ReadonlyArray<SceneWant>) =>
  // oxlint-disable-next-line effecttsgo/global-json -- a comparison key, never decoded
  JSON.stringify(wants);

const sameSet = (first: ReadonlySet<string>, second: ReadonlySet<string>) =>
  first.size === second.size && Arr.every([...first], (id) => second.has(id));

const sameMap = (first: Drawable, second: Drawable) =>
  sameContent(first.state.data, second.state.data) &&
  sameContent(first.state.layout, second.state.layout) &&
  sameSet(first.revealed, second.revealed);

interface Drawing {
  readonly failed: boolean;
  readonly progress: Progress | null;
}

interface WorkerState {
  asked: { readonly map: Drawable; readonly wants: string } | undefined;
  drawing: Drawing;
  number: number;
  worker: Worker | undefined;
}

const sceneWorker = () => {
  const listeners = new Set<() => void>();
  const held: WorkerState = {
    asked: undefined,
    drawing: { failed: false, progress: null },
    number: 0,
    worker: undefined,
  };

  const publish = (drawing: Drawing) => {
    held.drawing = drawing;

    for (const listener of listeners) {
      listener();
    }
  };

  const hear = (answer: SceneAnswer) => {
    const { asked } = held;

    if (answer.ask !== held.number || asked === undefined) {
      return;
    }

    rememberScenes({
      data: asked.map.state.data,
      drawn: answer.drawn,
      layout: asked.map.state.layout,
      revealed: asked.map.revealed,
      routes: answer.routes,
    });
    publish({
      failed: false,
      progress: {
        done: answer.done,
        fitted: answer.fitted,
        map: asked.map,
        wants: asked.wants,
      },
    });
  };

  const start = () => {
    const worker = new CheckWorker({ name: "scene drawing" });

    worker.addEventListener("message", (event: MessageEvent<unknown>) => {
      const read = readSceneAnswer(event.data);

      if (read !== undefined) {
        hear(read);
      }
    });
    worker.addEventListener("error", fail);

    return worker;
  };

  const fail = () => {
    held.worker?.terminate();
    held.worker = undefined;
    publish({ failed: true, progress: null });
  };

  const send = (message: SceneAsk) => {
    try {
      held.worker ??= start();
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a Worker, not a window
      held.worker.postMessage(message);
    } catch {
      fail();
    }
  };

  return {
    ask: (map: Drawable, wants: ReadonlyArray<SceneWant>) => {
      const key = wantsKeyOf(wants);

      if (
        held.asked !== undefined &&
        held.asked.wants === key &&
        sameMap(held.asked.map, map)
      ) {
        held.asked = { map, wants: key };

        return;
      }

      held.asked = { map, wants: key };
      held.number += 1;
      send({
        ask: held.number,
        data: map.state.data,
        kind: "scene ask",
        layout: map.state.layout,
        revealed: [...map.revealed],
        wants,
      });
    },
    close: () => {
      held.worker?.terminate();
      held.worker = undefined;
      held.asked = undefined;
    },
    drawing: () => held.drawing,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

const wantOf = (
  as: Pick<DrawnAs, "labelFirst" | "view" | "zoom">,
  labelled: ReadonlySet<string> | undefined,
  fit: SceneWant["fit"]
): SceneWant => ({
  fit,
  labelFirst: as.labelFirst ?? [],
  labelled: labelled === undefined ? null : [...labelled],
  view: as.view,
  zoom: as.zoom,
});

const wantsOf = ({
  as,
  canvas,
  extras,
  fitTo,
}: {
  readonly as: DrawnAs;
  readonly canvas: CanvasSize | undefined;
  readonly extras: FitExtras;
  readonly fitTo: ReadonlySet<string>;
}): ReadonlyArray<SceneWant> => [
  wantOf(as, as.labelled, null),
  ...(canvas === undefined
    ? []
    : [wantOf(as, as.labelled, { extras, fitTo: [...fitTo], size: canvas })]),
  ...Arr.map(as.later, (labelled) => wantOf(as, labelled, null)),
];

const drawingNow = ({
  as,
  live,
  next,
  progress,
  shown,
  wantsKey,
}: {
  readonly as: DrawnAs;
  readonly live: boolean;
  readonly next: Shown;
  readonly progress: Progress | null;
  readonly shown: Shown;
  readonly wantsKey: string;
}) => {
  const known =
    knownSceneOf({
      data: next.state.data,
      labelFirst: as.labelFirst,
      labelled: as.labelled,
      layout: next.state.layout,
      revealed: next.revealed,
      view: as.view,
      zoom: as.zoom,
    }) !== undefined;

  const answered =
    progress !== null &&
    progress.wants === wantsKey &&
    sameMap(progress.map, next);

  const drawNow =
    !live ||
    known ||
    answered ||
    sameContent(shown.state.data, next.state.data);

  if (!drawNow) {
    return { ask: true, target: shown, warm: false };
  }

  const fitHeld = live && answered && !progress.fitted;

  const drawing =
    live && progress !== null && !progress.done && sameMap(progress.map, next);

  return {
    ask: false,
    target: fitHeld ? { ...next, fitKey: shown.fitKey } : next,
    warm: !drawing,
  };
};

export const useDrawnMap = ({
  as,
  extras,
  fitTo,
  next,
  size,
}: {
  readonly as: DrawnAs;
  readonly extras: FitExtras;
  readonly fitTo: ReadonlySet<string>;
  readonly next: Drawable & { readonly fitKey: string };
  readonly size: () => CanvasSize | undefined;
}): DrawnMap => {
  const workers = "Worker" in globalThis;
  const [shown, setShown] = useState<Shown>(next);
  const drawer = useMemo(() => sceneWorker(), []);
  const { failed, progress } = useSyncExternalStore(
    drawer.subscribe,
    drawer.drawing
  );

  const wants = wantsOf({ as, canvas: size(), extras, fitTo });
  const wantsKey = wantsKeyOf(wants);
  const { ask, target, warm } = drawingNow({
    as,
    live: workers && !failed,
    next,
    progress,
    shown,
    wantsKey,
  });

  if (
    target.state !== shown.state ||
    target.revealed !== shown.revealed ||
    target.fitKey !== shown.fitKey
  ) {
    setShown(target);
  }

  const asking = useEffectEvent((map: Drawable, key: string) => {
    if (key === wantsKey) {
      drawer.ask(map, wants);
    }
  });

  useEffect(() => {
    if (ask) {
      asking(next, wantsKey);
    }
  }, [ask, next, wantsKey]);

  useEffect(
    () => () => {
      drawer.close();
    },
    [drawer]
  );

  return { ...target, warm };
};
