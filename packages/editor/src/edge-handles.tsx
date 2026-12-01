import {
  handleRadius,
  handleStroke,
  hopEndAt,
  hopEndsOf,
} from "@axonometric/contracts";
import type { View } from "@axonometric/contracts";
import {
  ConnectPort,
  ConnectPorts,
} from "@axonometric/ui/components/connect-ports";
import type {
  ConnectDraft,
  ConnectMessage,
} from "@axonometric/ui/components/connect-ports";
import { use, useMemo, useState } from "react";

import { useConnections } from "./connections-context.ts";
import { EditorSceneContext, EditorViewContext } from "./editor-view.ts";
import { groundAt } from "./ground-at.ts";
import { drawHopKey, useHopDraft } from "./hop-draft-context.ts";
import type { HopStretch } from "./hop-draft-context.ts";
import { useSelection } from "./selection-context.ts";
import { useStructuresById } from "./structures.ts";
import { HoveredIdContext } from "./tooltip-context.ts";

const handleClass =
  "fill-paper stroke-pending cursor-crosshair data-[connect=target]:fill-pending";
const hiddenEndClass =
  "fill-paper stroke-pending pointer-events-none opacity-0 data-[connect=target]:fill-pending data-[connect=target]:opacity-100";

export function EdgeHandles({ view }: { readonly view: View }) {
  const editor = use(EditorViewContext);
  const scene = use(EditorSceneContext);
  const connections = useConnections();
  const drafting = useHopDraft();
  const { selected } = useSelection();
  const hovered = use(HoveredIdContext);
  const byId = useStructuresById();
  const live = connections?.canPropose === true && drafting !== null;
  const stretch = drafting?.stretch ?? null;
  const revealed = editor?.revealed;

  const [near, setNear] = useState<string | null>(null);
  const owner = stretch?.from ?? selected ?? hovered ?? near;

  const ends = useMemo(
    () =>
      scene === null || revealed === undefined
        ? []
        : hopEndsOf({ revealed, scene }),
    [scene, revealed]
  );

  const byKey = useMemo(
    () => new Map(ends.map((end) => [end.key, end])),
    [ends]
  );

  if (editor === null || scene === null || !live) {
    return <g data-edge-handles="off" />;
  }

  const nameOf = (id: string) => byId.get(id)?.name ?? id;
  const ownerOf = (key: string) => byKey.get(key)?.owner ?? key;

  const label = (key: string) => {
    const end = byKey.get(key);

    if (end === undefined) {
      return key;
    }

    return end.side === "centre"
      ? nameOf(end.owner)
      : `${nameOf(end.owner)}, ${end.side} edge`;
  };

  const message = (said: ConnectMessage) => {
    if (said.type === "start") {
      return `Drawing a hop from ${nameOf(ownerOf(said.from))}. Arrows pick where it goes, Enter names it, Escape cancels.`;
    }

    if (said.type === "target") {
      return `To ${label(said.to)}.`;
    }

    return said.type === "connect"
      ? `Hop from ${nameOf(ownerOf(said.from))} to ${nameOf(ownerOf(said.to))}. Name it to propose it.`
      : "Hop canceled.";
  };

  const stretchOf = (draft: ConnectDraft | null): HopStretch | null => {
    const start = draft === null ? undefined : byKey.get(draft.from);

    return draft === null || start === undefined
      ? null
      : {
          end: { x: draft.x, y: draft.y },
          from: start.owner,
          over: draft.to === null ? null : ownerOf(draft.to),
          start: start.at,
        };
  };

  const firstEndOf = (id: string | undefined) =>
    ends.find((end) => end.owner === id)?.key ?? null;

  return (
    <ConnectPorts
      canConnect={(from, to) => {
        const target = ownerOf(to);

        return ownerOf(from) !== target && editor.revealed.has(target);
      }}
      data-edge-handles={owner ?? "off"}
      label={label}
      message={message}
      onConnect={(from, to) => {
        drafting.begin(ownerOf(from), ownerOf(to));

        return true;
      }}
      onDraft={(draft) => {
        drafting.stretchTo(stretchOf(draft));
      }}
      point={(element, at) =>
        element instanceof SVGGraphicsElement
          ? groundAt({ element, event: at, view })
          : undefined
      }
      sourceOf={(target) =>
        firstEndOf(
          target.closest<SVGElement>("[data-structure]")?.dataset.structure
        )
      }
      startKey={drawHopKey}
      targetAt={(point, from) =>
        hopEndAt({
          ends,
          except: ownerOf(from),
          placements: editor.placements,
          point,
          revealed: editor.revealed,
          view,
        })?.key ?? null
      }
    >
      {ends.map((end) =>
        end.owner === owner && end.side !== "centre" ? (
          <ConnectPort
            className={handleClass}
            cx={end.at.sx}
            cy={end.at.sy}
            data-edge-handle={end.side}
            data-edge-owner={owner}
            key={end.key}
            onPointerEnter={() => {
              setNear(owner);
            }}
            onPointerLeave={() => {
              setNear(null);
            }}
            r={handleRadius}
            strokeWidth={handleStroke}
            value={end.key}
          />
        ) : (
          <ConnectPort
            className={hiddenEndClass}
            cx={end.at.sx}
            cy={end.at.sy}
            key={end.key}
            r={handleRadius}
            strokeWidth={handleStroke}
            value={end.key}
          />
        )
      )}
    </ConnectPorts>
  );
}
