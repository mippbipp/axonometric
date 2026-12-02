import { groundProjections, samePosition } from "@axonometric/contracts";
import type {
  GridPoint,
  LayoutChange,
  Placement,
  StructureMove,
  View,
} from "@axonometric/contracts";
import {
  GroundDrag,
  GroundHandle,
} from "@axonometric/ui/components/ground-drag";
import type {
  GroundBox,
  GroundCorner,
  GroundDraft,
  GroundPress,
} from "@axonometric/ui/components/ground-drag";
import { Array as Arr } from "effect";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";

import { useDragPreview } from "./drag-preview-context.ts";
import { dragShiftOf, useShiftDrawing } from "./drag-shift.ts";
import { useEditing } from "./editing-context.ts";
import { groundAt } from "./ground-at.ts";
import {
  boxOf,
  largeStep,
  movesTo,
  picks,
  saveMove,
  step,
} from "./ground-moves.ts";
import { useDropOutlines } from "./outlines-context.ts";
import { useSelection } from "./selection-context.ts";
import { useStructuresById } from "./structures.ts";
import { useDrop } from "./use-drop.ts";
import { useWalkthrough } from "./walkthrough-context.ts";

const minSide = 0.5;

const corners: ReadonlyArray<GroundCorner> = ["nw", "ne", "se", "sw"];

const cornerNames = {
  ne: "north-east",
  nw: "north-west",
  se: "south-east",
  sw: "south-west",
} as const satisfies Record<GroundCorner, string>;

const isEast = (corner: GroundCorner) => corner === "ne" || corner === "se";

const isSouth = (corner: GroundCorner) => corner === "se" || corner === "sw";

const cornerPoint = (
  placement: Placement,
  corner: GroundCorner
): GridPoint => ({
  x: isEast(corner) ? placement.x + placement.w : placement.x,
  y: isSouth(corner) ? placement.y + placement.d : placement.y,
});

const placementOf = ({ height, width, x, y }: GroundBox): Placement => ({
  d: height,
  w: width,
  x,
  y,
});

interface Drag {
  readonly id: string;
  readonly ids: ReadonlyArray<string>;
  readonly moves: ReadonlyArray<StructureMove>;
  readonly next: Placement;
  readonly refusal: string | undefined;
  readonly resizing: boolean;
  readonly start: Placement;
}

const movesChange = (
  moves: ReadonlyArray<StructureMove>
): ReadonlyArray<LayoutChange> =>
  Arr.isReadonlyArrayNonEmpty(moves)
    ? [{ by: "engineer", id: "preview", kind: "move", moves }]
    : [];

const previewChanges = (drag: Drag): ReadonlyArray<LayoutChange> =>
  drag.resizing
    ? [
        {
          by: "engineer",
          footprint: { d: drag.next.d, w: drag.next.w },
          id: "preview",
          kind: "resize",
          target: { id: drag.id, kind: "structure" },
        },
        ...(samePosition(drag.next, drag.start) ? [] : movesChange(drag.moves)),
      ]
    : movesChange(drag.moves);

export function LayoutEditor({
  children,
  placements,
  view,
}: {
  readonly children: ReactNode;
  readonly placements: Readonly<Partial<Record<string, Placement>>>;
  readonly view: View;
}) {
  const editing = useEditing();
  const dropping = useDrop();
  const preview = useDragPreview();
  const setOutlines = useDropOutlines()?.set;
  const { state } = useWalkthrough();
  const { multiSelection, selected } = useSelection();
  const byId = useStructuresById();
  const root = useRef<SVGGElement>(null);
  const [drag, setDrag] = useState<Drag | undefined>();
  const live = editing?.canEdit === true;

  const boxes = useMemo(() => {
    const all: Record<string, GroundBox> = {};

    for (const [id, placement] of Object.entries(placements)) {
      if (placement !== undefined) {
        all[id] = boxOf(placement);
      }
    }

    return all;
  }, [placements]);

  const shift = useMemo(
    () =>
      dragShiftOf({
        by:
          drag === undefined
            ? undefined
            : { x: drag.next.x - drag.start.x, y: drag.next.y - drag.start.y },
        changing: drag?.ids,
        hops: state.data.hops,
        ids: drag === undefined || drag.resizing ? [] : drag.ids,
        view,
      }),
    [drag, view, state.data.hops]
  );

  useShiftDrawing({ root, shift });

  useEffect(() => {
    if (drag === undefined) {
      preview?.clear();

      return;
    }

    preview?.show({ changes: previewChanges(drag), refusal: drag.refusal });
  }, [drag, preview]);

  useEffect(() => {
    setOutlines?.(
      drag === undefined
        ? undefined
        : {
            moving: drag.resizing
              ? [{ from: drag.start, id: drag.id, to: drag.next }]
              : Arr.flatMap(drag.moves, ({ position, target }) => {
                  const from = placements[target.id];

                  return from === undefined
                    ? []
                    : [{ from, id: target.id, to: { ...from, ...position } }];
                }),
            refusal: drag.refusal,
          }
    );
  }, [drag, placements, setOutlines]);

  const moveRefusal = (
    to: Readonly<Record<string, GridPoint>>,
    id: string,
    next: Placement
  ) =>
    Object.keys(to).length > 1
      ? editing?.refusalOfMoves(movesTo(to))
      : dropping.refusalOf(id, next);

  const dragOf = (draft: GroundDraft): Drag | undefined => {
    if (draft.kind === "resize") {
      const start = placementOf(draft.from);
      const next = placementOf(draft.to);

      return {
        id: draft.key,
        ids: [draft.key],
        moves: movesTo({ [draft.key]: { x: next.x, y: next.y } }),
        next,
        refusal: dropping.refusalOf(draft.key, next),
        resizing: true,
        start,
      };
    }

    const [id] = draft.keys;

    if (id === undefined) {
      return undefined;
    }

    const start = placements[id];
    const at = draft.to[id];

    if (start === undefined || at === undefined) {
      return undefined;
    }

    const next = { ...start, ...at };

    return {
      id,
      ids: Object.keys(draft.to),
      moves: movesTo(draft.to),
      next,
      refusal: moveRefusal(draft.to, id, next),
      resizing: false,
      start,
    };
  };

  const keysFor = (target: Element | null, press: GroundPress) => {
    const { input } = press;

    if (picks(press)) {
      return [];
    }

    if (input === "keyboard" && multiSelection.size > 0) {
      return [...multiSelection];
    }

    const id =
      target?.closest<SVGElement>("[data-structure]")?.dataset.structure ??
      (input === "keyboard"
        ? target?.closest<SVGElement>("[data-resize-handles]")?.dataset
            .resizeHandles
        : undefined);

    if (id === undefined) {
      return [];
    }

    return multiSelection.has(id)
      ? [id, ...[...multiSelection].filter((other) => other !== id)]
      : [id];
  };

  const onResize = (id: string, box: GroundBox) =>
    dropping.drop(id, placementOf(box)) === undefined;

  const handlesAt =
    selected === null || multiSelection.size > 0
      ? undefined
      : drag?.id === selected
        ? drag.next
        : placements[selected];

  return (
    <GroundDrag
      boxes={boxes}
      data-layout-editor={live ? "on" : "off"}
      disabled={!live}
      groundAt={(element, at) =>
        element instanceof SVGGraphicsElement
          ? groundAt({ element, event: at, view })
          : undefined
      }
      keysFor={keysFor}
      label={(id) => byId.get(id)?.name}
      largeStep={largeStep}
      minSize={minSide}
      onDraft={(draft) => {
        setDrag(draft === null ? undefined : dragOf(draft));
      }}
      onMove={(to, { input }) =>
        saveMove({
          dropOne: (id, next) => {
            const now = state.layout.structures[id];

            return dropping.drop(
              id,
              now === undefined ? next : { ...next, d: now.d, w: now.w }
            );
          },
          editing,
          input,
          isOpenAdd: dropping.isOpenAdd,
          placements,
          to,
        })
      }
      onResize={onResize}
      ref={root}
      step={step}
    >
      {children}
      {live && selected !== null && handlesAt !== undefined ? (
        <ResizeHandles
          id={selected}
          name={byId.get(selected)?.name ?? selected}
          placement={handlesAt}
          view={view}
        />
      ) : null}
    </GroundDrag>
  );
}

const handleSize = 12;

function ResizeHandles({
  id,
  name,
  placement,
  view,
}: {
  readonly id: string;
  readonly name: string;
  readonly placement: Placement;
  readonly view: View;
}) {
  const ground = groundProjections[view];

  return (
    <g data-resize-handles={id}>
      {Arr.map(corners, (corner) => {
        const at = ground.toScreen(cornerPoint(placement, corner));

        return (
          <GroundHandle
            aria-label={`Resize ${name} from its ${cornerNames[corner]} corner`}
            className="fill-paper stroke-pending focus-visible:outline-ink outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-dashed"
            corner={corner}
            height={handleSize}
            key={corner}
            owner={id}
            strokeWidth={1.5}
            width={handleSize}
            x={at.sx - handleSize / 2}
            y={at.sy - handleSize / 2}
          />
        );
      })}
    </g>
  );
}
