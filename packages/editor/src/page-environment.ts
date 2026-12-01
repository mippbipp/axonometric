import { pagePaint } from "@axonometric/drawing";
import type { DrawingEnvironment } from "@axonometric/drawing";

import { PageFrame, PageLayers } from "./page-drawing.tsx";

export const pageDrawing: DrawingEnvironment = {
  Frame: PageFrame,
  idOf: () => null,
  Layers: PageLayers,
  live: true,
  paint: pagePaint,
};
