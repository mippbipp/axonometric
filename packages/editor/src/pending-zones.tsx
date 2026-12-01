import { groupMark, marked, textBoxesOf } from "@axonometric/contracts";
import type { Scene } from "@axonometric/contracts";
import { Array as Arr } from "effect";
import { useMemo } from "react";

import { OutlineLines } from "./outline-paths.tsx";
import { useProposedMapIgnoringEdit } from "./proposed-context.ts";

export function PendingZones({ scene }: { readonly scene: Scene }) {
  const proposed = useProposedMapIgnoringEdit();
  const text = useMemo(() => textBoxesOf(scene), [scene]);

  const pending =
    proposed === undefined ? undefined : marked(proposed, { name: groupMark });

  if (pending === undefined || pending.size === 0) {
    return null;
  }

  return (
    <g aria-hidden="true" className="pointer-events-none">
      {Arr.flatMap(scene.zones, ({ plate, zone }) =>
        pending.has(zone.group.id)
          ? [
              <OutlineLines
                className="stroke-pending"
                closed
                dash="6 4"
                id={zone.group.id}
                key={zone.group.id}
                mark={{ "data-pending-zone": zone.group.id }}
                points={plate}
                text={text}
                width={1.6}
              />,
            ]
          : []
      )}
    </g>
  );
}
