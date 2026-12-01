import { groundProjections } from "@axonometric/contracts";
import type { GridPoint, HopEnds, Scene, View } from "@axonometric/contracts";
import { Array as Arr } from "effect";
import { createContext, use, useEffect } from "react";
import type { RefObject } from "react";

export interface DragShift {
  readonly groups: ReadonlyArray<string>;
  readonly hiddenHops: ReadonlySet<string>;
  readonly offset: { readonly x: number; readonly y: number };
  readonly structures: ReadonlySet<string>;
}

export const dragShiftOf = ({
  by,
  ids = [],
  changing = ids,
  groups = [],
  hops,
  view,
}: {
  readonly by: GridPoint | undefined;
  readonly changing?: ReadonlyArray<string> | undefined;
  readonly groups?: ReadonlyArray<string>;
  readonly hops: ReadonlyArray<HopEnds>;
  readonly ids?: ReadonlyArray<string>;
  readonly view: View;
}): DragShift | undefined => {
  if (by === undefined || changing.length === 0) {
    return undefined;
  }

  const ground = groundProjections[view];
  const from = ground.toScreen({ x: 0, y: 0 });
  const to = ground.toScreen(by);

  return {
    groups,
    hiddenHops: new Set(
      Arr.map(
        Arr.filter(
          hops,
          (hop) => changing.includes(hop.from) || changing.includes(hop.to)
        ),
        ({ id }) => id
      )
    ),
    offset: { x: to.sx - from.sx, y: to.sy - from.sy },
    structures: new Set(ids),
  };
};

const shiftDrawing = (root: ParentNode, shift: DragShift | undefined) => {
  for (const element of root.querySelectorAll<SVGElement>(
    "[data-drag-shifted]"
  )) {
    element.removeAttribute("transform");
    delete element.dataset.dragShifted;
  }

  for (const element of root.querySelectorAll<SVGElement>(
    "[data-drag-hidden]"
  )) {
    delete element.dataset.dragHidden;
  }

  if (shift === undefined) {
    return;
  }

  for (const id of shift.hiddenHops) {
    const hop = CSS.escape(id);

    for (const element of root.querySelectorAll<SVGElement>(
      `[data-hop="${hop}"], [data-hidden-hop="${hop}"], [data-hop-label="${hop}"], [data-hop-pending="${hop}"]`
    )) {
      element.dataset.dragHidden = "";
    }
  }

  const selector = Arr.join(
    [
      ...Arr.map([...shift.structures], (moving) => {
        const id = CSS.escape(moving);

        return `[data-structure="${id}"], [data-name-tag="${id}"]`;
      }),
      ...Arr.map(shift.groups, (group) => `[data-zone="${CSS.escape(group)}"]`),
    ],
    ", "
  );

  const shifted =
    selector === "" ? [] : root.querySelectorAll<SVGElement>(selector);

  for (const element of shifted) {
    element.setAttribute(
      "transform",
      `translate(${shift.offset.x} ${shift.offset.y})`
    );
    element.dataset.dragShifted = "";
  }
};

export const DrawnShiftContext = createContext<RefObject<
  DragShift | undefined
> | null>(null);

export const useShiftDrawing = ({
  root,
  shift,
}: {
  readonly root: RefObject<SVGGElement | null>;
  readonly shift: DragShift | undefined;
}) => {
  const drawnRef = use(DrawnShiftContext);

  useEffect(() => {
    const canvas = root.current?.ownerSVGElement;

    if (canvas !== null && canvas !== undefined) {
      shiftDrawing(canvas, shift);
    }

    if (drawnRef !== null && shift !== undefined) {
      drawnRef.current = shift;
    }

    return () => {
      if (drawnRef !== null && drawnRef.current === shift) {
        drawnRef.current = undefined;
      }
    };
  }, [root, shift, drawnRef]);
};

export const shiftedSceneOf = ({
  scene,
  shift,
}: {
  readonly scene: Scene;
  readonly shift: DragShift | undefined;
}): Scene => {
  if (shift === undefined) {
    return scene;
  }

  const { x, y } = shift.offset;

  return {
    ...scene,
    hops: Arr.filter(scene.hops, ({ hop }) => !shift.hiddenHops.has(hop.id)),
    structures: Arr.map(scene.structures, (placed) =>
      shift.structures.has(placed.structure.id)
        ? {
            ...placed,
            bounds: {
              bottom: placed.bounds.bottom + y,
              left: placed.bounds.left + x,
              right: placed.bounds.right + x,
              top: placed.bounds.top + y,
            },
          }
        : placed
    ),
  };
};
