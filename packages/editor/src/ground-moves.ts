import { nudgeMoves } from "@axonometric/contracts";
import type {
  GridPoint,
  Placement,
  StructureMove,
} from "@axonometric/contracts";
import type {
  GroundBox,
  GroundInput,
  GroundPress,
} from "@axonometric/ui/components/ground-drag";
import { Array as Arr } from "effect";

import type { Editing } from "./editing-context.ts";

export const step = 0.5;

export const largeStep = 2;

export const boxOf = ({ d, w, x, y }: Placement): GroundBox => ({
  height: d,
  width: w,
  x,
  y,
});

export const movesTo = (
  to: Readonly<Record<string, GridPoint>>
): ReadonlyArray<StructureMove> =>
  Arr.map(Object.entries(to), ([id, position]) => ({
    position,
    target: { id, kind: "structure" as const },
  }));

export const picks = (press: GroundPress) =>
  press.input === "pointer" && press.event.shiftKey;

export const saveMove = ({
  dropOne,
  editing,
  input,
  nudgeOne,
  placements,
  to,
}: {
  readonly dropOne?: (id: string, next: Placement) => string | undefined;
  readonly editing: Editing | null;
  readonly input: GroundInput;
  readonly nudgeOne?: (id: string, delta: GridPoint) => string | undefined;
  readonly placements: Readonly<Partial<Record<string, Placement>>>;
  readonly to: Readonly<Record<string, GridPoint>>;
}) => {
  const ids = Object.keys(to);
  const [id] = ids;
  const start = id === undefined ? undefined : placements[id];
  const at = id === undefined ? undefined : to[id];

  if (
    editing === null ||
    id === undefined ||
    start === undefined ||
    at === undefined
  ) {
    return false;
  }

  if (input === "keyboard") {
    const delta = { x: at.x - start.x, y: at.y - start.y };

    return (
      (ids.length === 1 && nudgeOne !== undefined
        ? nudgeOne(id, delta)
        : editing.arrange((latest) =>
            nudgeMoves({ delta, ids, placements: latest })
          )) === undefined
    );
  }

  return (
    (ids.length === 1 && dropOne !== undefined
      ? dropOne(id, { ...start, ...at })
      : editing.arrange(() => movesTo(to))) === undefined
  );
};
