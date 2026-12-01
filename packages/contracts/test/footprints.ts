import { assert } from "@effect/vitest";

import type { Layout, Placement } from "../src/index.ts";

export const placementOf = (layout: Layout, id: string): Placement => {
  const placement = layout.structures[id];

  assert.isDefined(placement, `${id} has no placement`);

  return placement;
};

export const grow = (box: Placement, by: number): Placement => ({
  d: box.d + 2 * by,
  w: box.w + 2 * by,
  x: box.x - by,
  y: box.y - by,
});
