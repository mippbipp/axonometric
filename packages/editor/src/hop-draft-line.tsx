import type { MapState, ScreenPoint, View } from "@axonometric/contracts";
import {
  previewPieces,
  previewRoute,
  straightLine,
} from "@axonometric/contracts";
import { Array as Arr, Option } from "effect";
import { use, useMemo } from "react";

import { EditorSceneContext } from "./editor-view.ts";
import { useHopDraft } from "./hop-draft-context.ts";

export function HopDraftLine({
  revealed,
  state,
  view,
}: {
  readonly revealed: ReadonlySet<string>;
  readonly state: MapState;
  readonly view: View;
}) {
  const drafting = useHopDraft();
  const scene = use(EditorSceneContext);
  const stretch = drafting?.stretch ?? null;
  const draft = drafting?.draft ?? null;

  const from = stretch?.from ?? draft?.from ?? null;
  const to = stretch === null ? (draft?.to ?? null) : stretch.over;

  const routed = useMemo(
    () =>
      from === null || to === null
        ? Option.none<ReadonlyArray<ScreenPoint>>()
        : previewRoute({
            data: state.data,
            from,
            layout: state.layout,
            revealed,
            to,
            view,
          }),
    [from, to, state.data, state.layout, revealed, view]
  );

  if (from === null || scene === null) {
    return null;
  }

  const straight =
    stretch === null
      ? undefined
      : straightLine({ end: stretch.end, start: stretch.start, view });

  const line = Option.isSome(routed) ? routed.value : straight;

  if (line === undefined || line.length < 2) {
    return null;
  }

  const pieces = previewPieces({ line, scene });

  return (
    <g
      aria-hidden="true"
      className={
        to === null
          ? "stroke-pending pointer-events-none opacity-60"
          : "stroke-pending pointer-events-none"
      }
      strokeDasharray="6 3"
      strokeWidth={2.2}
    >
      {Arr.map(pieces, ({ end, start }) => (
        <line
          data-hop-preview={from}
          data-over={to ?? ""}
          data-routed={Option.isSome(routed)}
          key={`${start.sx},${start.sy},${end.sx},${end.sy}`}
          x1={start.sx}
          x2={end.sx}
          y1={start.sy}
          y2={end.sy}
        />
      ))}
    </g>
  );
}
