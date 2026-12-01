import {
  arrowPolygon,
  groundOutline,
  groundProjections,
  toPoints,
} from "@axonometric/contracts";
import type {
  CompareMarks,
  Placement,
  SceneHop,
  SceneStructure,
  View,
} from "@axonometric/contracts";
import { Array as Arr } from "effect";

import { looks } from "./compare-looks.ts";

const firstGap = 0.25;

const ringStep = 0.3;

const grown = (placement: Placement, gap: number): Placement => ({
  d: placement.d + gap * 2,
  w: placement.w + gap * 2,
  x: placement.x - gap,
  y: placement.y - gap,
});

export function CompareRings({
  marks,
  structures,
  view,
}: {
  readonly marks: CompareMarks | null;
  readonly structures: ReadonlyArray<SceneStructure>;
  readonly view: View;
}) {
  if (marks === null) {
    return null;
  }

  const ground = groundProjections[view];

  return (
    <g aria-hidden="true" className="pointer-events-none">
      {Arr.flatMap(structures, ({ placement, structure }) => {
        const kinds = marks.structures.get(structure.id) ?? [];
        const origin = marks.origins.get(structure.id);

        return [
          ...(origin === undefined
            ? []
            : [
                <polygon
                  className={`${looks.origin.stroke} fill-none`}
                  data-compare-origin={structure.id}
                  key={`${structure.id}-origin`}
                  points={toPoints(groundOutline(origin, ground))}
                  strokeDasharray={looks.origin.dash}
                  strokeLinecap="round"
                  strokeWidth={1.6}
                />,
              ]),
          ...Arr.map(kinds, (kind, index) => (
            <polygon
              className={`${looks[kind].stroke} fill-none`}
              data-compare-ring={kind}
              data-compare-structure={structure.id}
              key={`${structure.id}-${kind}`}
              points={toPoints(
                groundOutline(
                  grown(placement, firstGap + ringStep * index),
                  ground
                )
              )}
              strokeDasharray={looks[kind].dash}
              strokeWidth={2}
            />
          )),
        ];
      })}
    </g>
  );
}

export function CompareHops({
  hops,
  marks,
}: {
  readonly hops: ReadonlyArray<SceneHop>;
  readonly marks: CompareMarks | null;
}) {
  if (marks === null) {
    return null;
  }

  return (
    <g className="pointer-events-none">
      {Arr.flatMap(hops, ({ hop, points }) => {
        const kind = marks.hops.get(hop.id);
        const head = arrowPolygon(points);

        return kind === undefined
          ? []
          : [
              <g
                aria-label={`Hop ${hop.label}, ${looks[kind].spoken}`}
                className={`${looks[kind].stroke} fill-none`}
                data-compare-hop={hop.id}
                data-compare-kind={kind}
                key={hop.id}
                role="graphics-symbol"
              >
                <polyline
                  points={toPoints(points)}
                  strokeDasharray={looks[kind].dash}
                  strokeLinejoin="round"
                  strokeWidth={6}
                />
                {head === undefined ? null : (
                  <polygon
                    points={toPoints(head)}
                    strokeLinejoin="round"
                    strokeWidth={4}
                  />
                )}
              </g>,
            ];
      })}
    </g>
  );
}
