import { dual } from "effect/Function";

import type { View } from "./plan.ts";

export const arrowLength = 10;

/** Half the width of a hop's arrowhead at its base, in drawing units. */
export const arrowHalfWidth = 4;

export const endClearance = 3;

export const fitZoom = 0.4;

export const endWidths: Readonly<
  Record<View, { readonly head: number; readonly start: number }>
> = {
  iso: { head: 0.49, start: 0.14 },
  plan: { head: 0.24, start: 0.09 },
};

export const cornerMargin = 0.5;

export const endRange = (length: number) =>
  length < 1
    ? { high: length, low: 0 }
    : { high: length - cornerMargin, low: cornerMargin };

export const endGap: {
  (b: number): (a: number) => number;
  (a: number, b: number): number;
} = dual(2, (a: number, b: number) => (a + b) / 2);

export interface EdgeEnds {
  readonly heads: number;
  readonly starts: number;
}

export const fitsEdge: {
  (ends: EdgeEnds): (length: number) => boolean;
  (length: number, ends: EdgeEnds): boolean;
} = dual(2, (length: number, { heads, starts }: EdgeEnds) => {
  const { head, start } = endWidths.iso;
  const { high, low } = endRange(length);

  if (heads + starts <= 1 + 1e-9) {
    return true;
  }

  const outer =
    starts >= 2 - 1e-9 ? start : starts > 1e-9 ? (start + head) / 2 : head;

  return heads * head + starts * start - outer <= high - low + 1e-9;
});
