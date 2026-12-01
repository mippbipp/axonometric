/* oxlint-disable perfectionist/sort-objects -- schema and table field order sets encoded JSON key order, message order and listing order, so it stays as written */
import {
  dragCheckOf,
  Layout,
  MapData,
  MapProblem,
} from "@axonometric/contracts";
import type { DragCheck } from "@axonometric/contracts";
import { Effect, Fiber, Schema } from "effect";

export const CheckMap = Schema.Struct({
  kind: Schema.Literal("map"),
  id: Schema.Int,
  data: MapData,
  before: Layout,
});

export const CheckStep = Schema.Struct({
  kind: Schema.Literal("step"),
  step: Schema.Int,
  map: Schema.Int,
  after: Layout,
  onScreen: Schema.String,
});

export const CheckRequest = Schema.Union([CheckMap, CheckStep]);

export type CheckMap = typeof CheckMap.Type;

export type CheckStep = typeof CheckStep.Type;

export type CheckRequest = typeof CheckRequest.Type;

export const CheckedProblem = Schema.Struct({
  problem: MapProblem,
  added: Schema.Boolean,
});

export const CheckAnswer = Schema.Struct({
  step: Schema.Int,
  problems: Schema.Array(CheckedProblem),
  complete: Schema.Boolean,
});

export type CheckAnswer = typeof CheckAnswer.Type;

const checkDrag = Effect.fnUntraced(function* ({
  answer,
  check,
  step: { after, onScreen, step },
}: {
  readonly answer: (found: CheckAnswer) => void;
  readonly check: DragCheck;
  readonly step: CheckStep;
}) {
  for (const { complete, problems } of check.step({ after, onScreen })) {
    answer({ complete, problems, step });

    if (!complete) {
      yield* Effect.yieldNow;
    }
  }
});

const warmUp = Effect.fnUntraced(function* (check: DragCheck) {
  for (const _ of check.warmUp()) {
    yield* Effect.yieldNow;
  }
});

interface Held {
  check: { readonly check: DragCheck; readonly map: number } | undefined;
  checking: Fiber.Fiber<void> | undefined;
}

export const dragChecker = (answer: (found: CheckAnswer) => void) => {
  const held: Held = { check: undefined, checking: undefined };

  const stop = () => {
    if (held.checking !== undefined) {
      Effect.runFork(Fiber.interrupt(held.checking));
      held.checking = undefined;
    }
  };

  return {
    map: (map: CheckMap) => {
      stop();
      held.check = { check: dragCheckOf(map), map: map.id };
      held.checking = Effect.runFork(warmUp(held.check.check));
    },
    step: (step: CheckStep) => {
      stop();

      if (held.check?.map === step.map) {
        held.checking = Effect.runFork(
          checkDrag({ answer, check: held.check.check, step })
        );
      }
    },
    close: stop,
  };
};
