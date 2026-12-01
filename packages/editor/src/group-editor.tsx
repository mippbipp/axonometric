import { groupMembers, toPoints } from "@axonometric/contracts";
import type {
  GridPoint,
  Layout,
  MapData,
  Placement,
  SceneZone,
  StructureMove,
  View,
} from "@axonometric/contracts";
import { CanvasItem } from "@axonometric/ui/components/canvas-items";
import { GroundDrag } from "@axonometric/ui/components/ground-drag";
import type {
  GroundBox,
  GroundDraft,
  GroundPress,
} from "@axonometric/ui/components/ground-drag";
import { Array as Arr } from "effect";
import { useEffect, useMemo, useRef, useState } from "react";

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
import { useWalkthrough } from "./walkthrough-context.ts";

interface Drag {
  readonly by: GridPoint;
  readonly group: string;
  readonly members: ReadonlyArray<readonly [string, Placement]>;
  readonly moves: ReadonlyArray<StructureMove>;
  readonly refusal: string | undefined;
}

const titleSelector = "[data-zone-title-hit]";

const shifted = (event: Event | undefined) =>
  (event instanceof MouseEvent || event instanceof KeyboardEvent) &&
  event.shiftKey;

const selectTitleBox = () => {
  requestAnimationFrame(() => {
    document
      .querySelector<HTMLInputElement>("[data-group-panel] [data-group-title]")
      ?.select();
  });
};

export function GroupEditor({
  data,
  layout,
  view,
  zones,
}: {
  readonly data: Pick<MapData, "structures">;
  readonly layout: Layout;
  readonly view: View;
  readonly zones: ReadonlyArray<SceneZone>;
}) {
  const editing = useEditing();
  const { state } = useWalkthrough();
  const { selectGroup } = useSelection();
  const preview = useDragPreview();
  const setOutlines = useDropOutlines()?.set;
  const byId = useStructuresById();
  const root = useRef<SVGGElement>(null);
  const [drag, setDrag] = useState<Drag | undefined>();
  const live = editing?.canEdit === true;

  const boxes = useMemo(() => {
    const all: Record<string, GroundBox> = {};

    for (const [id, placement] of Object.entries(layout.structures)) {
      all[id] = boxOf(placement);
    }

    return all;
  }, [layout.structures]);

  const shift = useMemo(
    () =>
      dragShiftOf({
        by: drag?.by,
        groups: drag === undefined ? [] : [drag.group],
        hops: state.data.hops,
        ids: drag === undefined ? [] : Arr.map(drag.members, ([id]) => id),
        view,
      }),
    [drag, view, state.data.hops]
  );

  useShiftDrawing({ root, shift });

  useEffect(() => {
    setOutlines?.(
      drag === undefined
        ? undefined
        : {
            moving: Arr.map(drag.members, ([id, from]) => ({
              from,
              id,
              to: { ...from, x: from.x + drag.by.x, y: from.y + drag.by.y },
            })),
            refusal: drag.refusal,
          }
    );
  }, [drag, setOutlines]);

  useEffect(() => {
    if (drag === undefined || !Arr.isReadonlyArrayNonEmpty(drag.moves)) {
      preview?.clear();

      return;
    }

    preview?.show({
      changes: [
        { by: "engineer", id: "preview", kind: "move", moves: drag.moves },
      ],
      refusal: drag.refusal,
    });
  }, [drag, preview]);

  const dragOf = (draft: GroundDraft): Drag | undefined => {
    if (draft.kind !== "move") {
      return undefined;
    }

    const members = Arr.flatMap(
      draft.keys,
      (id): ReadonlyArray<readonly [string, Placement]> => {
        const at = layout.structures[id];

        return at === undefined ? [] : [[id, at]];
      }
    );

    const [[first, start] = []] = members;
    const group = first === undefined ? undefined : byId.get(first)?.group;
    const at = first === undefined ? undefined : draft.to[first];

    if (group === undefined || start === undefined || at === undefined) {
      return undefined;
    }

    const by = { x: at.x - start.x, y: at.y - start.y };

    return {
      by,
      group,
      members,
      moves: movesTo(draft.to),
      refusal:
        by.x === 0 && by.y === 0
          ? undefined
          : editing?.refusalOfMoves(movesTo(draft.to)),
    };
  };

  const keysFor = (target: Element | null, press: GroundPress) => {
    const group =
      target?.closest<SVGElement>(titleSelector)?.dataset.zoneTitleHit;

    return group === undefined || picks(press)
      ? []
      : groupMembers({ data, group, layout });
  };

  const pin = (group: string, event: Event | undefined) => {
    if (!shifted(event)) {
      selectGroup(group);
    }
  };

  return (
    <GroundDrag
      boxes={boxes}
      data-dragging-group={drag?.group}
      data-group-editor={live ? "on" : "off"}
      disabled={!live}
      groundAt={(element, at) =>
        element instanceof SVGGraphicsElement
          ? groundAt({ element, event: at, view })
          : undefined
      }
      keysFor={keysFor}
      label={(id) => byId.get(id)?.name}
      largeStep={largeStep}
      onDraft={(draft) => {
        setDrag(draft === null ? undefined : dragOf(draft));
      }}
      onMove={(to, { input }) =>
        saveMove({ editing, input, placements: layout.structures, to })
      }
      ref={root}
      step={step}
    >
      {live
        ? Arr.flatMap(zones, ({ title, zone }) =>
            title === undefined
              ? []
              : [
                  <CanvasItem
                    aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight"
                    aria-label={`Group ${zone.group.title}`}
                    className="focus-visible:outline-ink cursor-move outline-none focus-visible:outline-1 focus-visible:outline-offset-4 focus-visible:outline-dashed"
                    data-zone-title-hit={zone.group.id}
                    key={zone.group.id}
                    onDoubleClick={() => {
                      selectGroup(zone.group.id);
                      selectTitleBox();
                    }}
                    onPress={(event) => {
                      pin(zone.group.id, event);
                    }}
                    value={`group:${zone.group.id}`}
                  >
                    <polygon
                      fill="transparent"
                      points={toPoints(title)}
                      stroke="none"
                    >
                      <title>
                        Click to open {zone.group.title}, double-click to rename
                        it, drag to move every structure in it
                      </title>
                    </polygon>
                  </CanvasItem>,
                ]
          )
        : null}
    </GroundDrag>
  );
}
