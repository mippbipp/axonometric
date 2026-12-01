import type { Layout, MapData, MapProblem } from "../src/index.ts";
import { drawingProblems } from "../src/index.ts";
import { layoutWideProblems } from "../src/layout-checks.ts";

export const layoutProblems = (
  data: MapData,
  layout: Layout
): ReadonlyArray<MapProblem> => [
  ...layoutWideProblems(data, layout),
  ...drawingProblems(data, layout),
];
