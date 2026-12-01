import type { Status } from "@axonometric/contracts";
import { dashes, fadedOpacity } from "@axonometric/contracts";
import { createContext, use } from "react";
import type { SVGProps } from "react";

import { useDrawing } from "./drawing-context.ts";
import type { Paint } from "./drawing-context.ts";
import { fadeAttributes } from "./fading.ts";
import type { FadeAttributes } from "./fading.ts";

export interface Look {
  /** The outline's dash pattern, or `undefined` for a solid line. */
  readonly dash: string | undefined;
  readonly face: string;
  readonly hatched: boolean;
  /** The opacity of hatching, or `undefined` for full strength. */
  readonly hatchOpacity: number | undefined;
  readonly paint: Paint;
  /** The fill of a part drawn in solid ink, such as a gate's band or a code. */
  readonly solid: string;
}

const offHatchOpacity = 0.3;

export const looksOf = (paint: Paint): Readonly<Record<Status, Look>> => ({
  live: {
    dash: undefined,
    face: paint.face,
    hatched: true,
    hatchOpacity: undefined,
    paint,
    solid: paint.ink,
  },
  off: {
    dash: undefined,
    face: paint.faceOff,
    hatched: true,
    hatchOpacity: offHatchOpacity,
    paint,
    solid: paint.muted,
  },
  planned: {
    dash: dashes.planned,
    face: paint.paper,
    hatched: false,
    hatchOpacity: undefined,
    paint,
    solid: paint.ink,
  },
});

export const LookContext = createContext<Look | null>(null);

export const useLook = (): Look => {
  const look = use(LookContext);
  const { paint } = useDrawing();

  return look ?? looksOf(paint).live;
};

export const useFace = (): string => useLook().face;

/**
 * What every part of a structure inherits from the group around it,
 * including the fading of a structure outside the spotlight.
 */
export const frameAttributes = ({
  faded,
  look,
}: {
  readonly faded?: boolean | undefined;
  readonly look: Look;
}): SVGProps<SVGGElement> & Pick<FadeAttributes, "data-faded"> => ({
  ...fadeAttributes({ faded, strength: fadedOpacity.structure }),
  stroke: look.paint.ink,
  strokeDasharray: look.dash,
  strokeLinejoin: "round",
  strokeWidth: 1.2,
});

export interface Hatching {
  readonly "data-hatch": "";
  readonly display: "none" | undefined;
  readonly fill: string;
  readonly opacity: number | undefined;
  readonly stroke: "none";
}

export const useHatching = (
  hatch: string | undefined
): Hatching | undefined => {
  const look = useLook();
  const { live } = useDrawing();

  return hatch !== undefined && (look.hatched || live)
    ? {
        "data-hatch": "",
        display: look.hatched ? undefined : "none",
        fill: `url(#${hatch})`,
        opacity: look.hatchOpacity,
        stroke: "none",
      }
    : undefined;
};
