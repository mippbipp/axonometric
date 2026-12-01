import type {
  GroundGesture,
  GroundStroke,
} from "@axonometric/ui/components/ground-gesture";
import type { ComponentProps } from "react";
import { expectTypeOf } from "vitest";

type NumberProps = ComponentProps<typeof GroundGesture<number>>;

expectTypeOf<NumberProps["onPress"]>().toEqualTypeOf<
  ((payload: number, event: MouseEvent) => void) | undefined
>();
expectTypeOf<NumberProps["onCommit"]>().toEqualTypeOf<
  (stroke: GroundStroke<number>) => void
>();
expectTypeOf<() => string>().not.toExtend<NumberProps["starts"]>();
