import { layoutAfterChanges } from "@axonometric/contracts";
import type {
  DraggedProblem,
  LayoutChange,
  MapState,
} from "@axonometric/contracts";
import { Array as Arr, Duration, Effect, Fiber, Result, Schema } from "effect";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import CheckWorker from "./check.worker.ts?worker&inline";
import { CheckAnswer, dragChecker } from "./drag-check.ts";
import type { CheckMap, CheckStep } from "./drag-check.ts";
import {
  ChangePreviewContext,
  nothingReported,
  PreviewContext,
  ReportContext,
  useDragReport,
} from "./drag-preview-context.ts";
import type {
  ChangePreview,
  ChangePreviewInput,
  DragPreview,
  DragPreviewInput,
  DragReport,
} from "./drag-preview-context.ts";
import { useEditing } from "./editing-context.ts";
import { DropOutlinesContext } from "./outlines-context.ts";
import type { DropOutlines } from "./outlines-context.ts";
import { useWalkthrough } from "./walkthrough-context.ts";

const settle = Duration.millis(120);

const checkOffGlobal = "axonometricDragCheckOff";

const none: ReadonlyArray<LayoutChange> = [];

interface Checked {
  readonly complete: boolean;
  readonly problems: ReadonlyArray<DraggedProblem>;
  readonly step: number;
}

const unchecked: Checked = { complete: true, problems: [], step: -1 };

const decodeAnswer = Schema.decodeUnknownResult(CheckAnswer);

const mapIds = { next: 0, of: new WeakMap<MapState, number>() };

const mapIdOf = (state: MapState) => {
  const known = mapIds.of.get(state);

  if (known !== undefined) {
    return known;
  }

  mapIds.next += 1;
  mapIds.of.set(state, mapIds.next);

  return mapIds.next;
};

interface DragChecker {
  readonly close: () => void;
  readonly map: (map: CheckMap) => void;
  readonly step: (step: CheckStep) => void;
}

const startChecker = (answer: (found: CheckAnswer) => void): DragChecker => {
  if (!("Worker" in globalThis)) {
    return dragChecker(answer);
  }

  const worker = new CheckWorker({ name: "drag check" });

  worker.addEventListener("message", (event: MessageEvent<unknown>) => {
    const decoded = decodeAnswer(event.data);

    if (Result.isSuccess(decoded)) {
      answer(decoded.success);
    }
  });

  const send = (message: CheckMap | CheckStep) => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a Worker, not a window
    worker.postMessage(message);
  };

  return {
    close: () => {
      worker.terminate();
    },
    map: send,
    step: send,
  };
};

export function DragPreviewProvider({
  children,
  state,
}: {
  readonly children: ReactNode;
  readonly state: MapState;
}) {
  const [drag, setDrag] = useState<DragPreviewInput | undefined>();
  const [checked, setChecked] = useState(unchecked);

  const [waitingOn, setWaitingOn] = useState(0);
  const { stop } = useWalkthrough();
  const checker = useRef<DragChecker | undefined>(undefined);
  const steps = useRef(0);
  const live =
    useEditing()?.canEdit === true && !Reflect.has(globalThis, checkOffGlobal);

  useEffect(() => {
    const started = live
      ? startChecker((found) => {
          if (found.step === steps.current) {
            setChecked(found);
          }
        })
      : undefined;

    checker.current = started;

    return () => {
      checker.current = undefined;
      started?.close();
    };
  }, [live]);

  useEffect(() => {
    if (!live) {
      return;
    }

    checker.current?.map({
      before: state.layout,
      data: state.data,
      id: mapIdOf(state),
      kind: "map",
    });
  }, [state, live]);

  const changes = drag?.changes ?? none;
  const refused = drag?.refusal !== undefined;

  useEffect(() => {
    steps.current += 1;

    const step = steps.current;

    setWaitingOn(step);

    const send = Effect.sync(() => {
      checker.current?.step({
        after: layoutAfterChanges({
          changes,
          hops: state.data.hops,
          layout: state.layout,
        }),
        kind: "step",
        map: mapIdOf(state),
        onScreen: stop.id,
        step,
      });
    });

    const fiber = Effect.runFork(
      changes.length === 0 || refused
        ? Effect.void
        : Effect.sleep(settle).pipe(Effect.andThen(send))
    );

    return () => {
      Effect.runFork(Fiber.interrupt(fiber));
    };
  }, [changes, refused, state, stop.id]);

  const [change, setChange] = useState<ChangePreviewInput | undefined>();

  const report = useMemo((): DragReport => {
    if (drag === undefined) {
      return change === undefined
        ? nothingReported
        : {
            problems: change.problems,
            refusal: change.refusal,
            source: "change",
          };
    }

    if (drag.refusal !== undefined) {
      return { problems: [], refusal: drag.refusal, source: "drag" };
    }

    return {
      complete: checked.complete && checked.step === waitingOn,
      problems: checked.problems,
      refusal: undefined,
      source: "drag",
    };
  }, [drag, checked, change, waitingOn]);

  const changePreview = useMemo(
    (): ChangePreview => ({
      clear: () => {
        setChange(undefined);
      },
      show: setChange,
    }),
    []
  );

  const preview = useMemo(
    (): DragPreview => ({
      clear: () => {
        setDrag(undefined);
        setChecked(unchecked);
      },
      show: setDrag,
    }),
    []
  );

  const [outlines, setOutlines] = useState<DropOutlines | undefined>();

  const outlineState = useMemo(
    () => ({ outlines, set: setOutlines }),
    [outlines]
  );

  return (
    <PreviewContext value={preview}>
      <ChangePreviewContext value={changePreview}>
        <DropOutlinesContext value={outlineState}>
          <ReportContext value={report}>{children}</ReportContext>
        </DropOutlinesContext>
      </ChangePreviewContext>
    </PreviewContext>
  );
}

export function DragWarnings({ className }: { readonly className?: string }) {
  const { complete = true, problems, refusal, source } = useDragReport();

  if (refusal === undefined && problems.length === 0) {
    return null;
  }

  const added = Arr.filter(problems, (item) => item.added).length;

  return (
    <section
      aria-label={`Warnings for this ${source}`}
      aria-live="polite"
      className={`border-refused bg-paper text-ink flex max-h-[45svh] shrink-0 flex-col border-2 text-xs ${className ?? ""}`}
      data-drag-warnings
    >
      {refusal === undefined ? (
        <>
          <h2
            className="shrink-0 px-3 pt-2 pb-1 tracking-widest uppercase opacity-70"
            data-checking={complete ? undefined : ""}
            data-drag-warnings-heading=""
          >
            {problems.length === 1
              ? "check would report 1 warning"
              : `check would report ${problems.length} warnings`}
            {added === 0 ? "" : `, ${added} new`}
            {complete ? "" : ", checking other chapters"}
          </h2>
          <ul
            className="flex min-h-0 flex-col gap-1.5 overflow-y-auto px-3 pb-2"
            data-drag-warnings-list=""
          >
            {Arr.map(problems, ({ added: isNew, problem }) => (
              <li
                className="flex flex-col"
                data-drag-warning=""
                data-warning-new={isNew}
                key={`${problem.file} ${problem.path} ${problem.message}`}
              >
                {isNew ? (
                  <b
                    className="text-2xs font-medium tracking-widest uppercase"
                    data-warning-badge=""
                  >
                    New from this {source}
                  </b>
                ) : null}
                <span data-warning-message="">{problem.message}</span>
                <span
                  className="text-2xs font-mono opacity-60"
                  data-warning-where=""
                >
                  {problem.path === ""
                    ? problem.file
                    : `${problem.file} ${problem.path}`}
                </span>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <h2
            className="shrink-0 px-3 pt-2 pb-1 tracking-widest uppercase opacity-70"
            data-drag-warnings-heading=""
          >
            {source === "drag"
              ? "This drop would be refused"
              : "This change would be refused"}
          </h2>
          <p className="min-h-0 overflow-y-auto px-3 pb-2" data-drag-refusal="">
            {refusal}
          </p>
        </>
      )}
    </section>
  );
}
