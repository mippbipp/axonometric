import { Array as Arr, Order } from "effect";

import { boxOutline, gridOnScreen } from "../src/index.ts";
import type {
  GridPoint,
  Placement,
  ScreenPoint,
  ScreenRect,
  Shape,
} from "../src/index.ts";

export interface Leg {
  readonly end: GridPoint;
  readonly start: GridPoint;
}

export const legsOf = (points: ReadonlyArray<GridPoint>): ReadonlyArray<Leg> =>
  Arr.flatMap(points, (start, index) => {
    const end = points[index + 1];

    return end === undefined ? [] : [{ end, start }];
  });

export const stepsOf = (
  points: ReadonlyArray<GridPoint>
): ReadonlyArray<string> =>
  Arr.flatMap(legsOf(points), ({ end, start }) => {
    const count = Math.abs(end.x - start.x + end.y - start.y) * 2;
    const dx = Math.sign(end.x - start.x) / 2;
    const dy = Math.sign(end.y - start.y) / 2;

    return Arr.map(Arr.range(0, count - 1), (step) => {
      const a = { x: start.x + dx * step, y: start.y + dy * step };
      const b = { x: a.x + dx, y: a.y + dy };
      const low = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) };
      const high = { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) };

      return `${low.x},${low.y}-${high.x},${high.y}`;
    });
  });

export const onEdge = (point: GridPoint | undefined, box: Placement) =>
  point !== undefined &&
  ((Arr.contains([box.x, box.x + box.w], point.x) &&
    point.y >= box.y &&
    point.y <= box.y + box.d) ||
    (Arr.contains([box.y, box.y + box.d], point.y) &&
      point.x >= box.x &&
      point.x <= box.x + box.w));

export const edgeOf = (point: GridPoint, next: GridPoint) => {
  if (next.x !== point.x) {
    return next.x > point.x ? 0 : 2;
  }

  return next.y > point.y ? 1 : 3;
};

export const facingEdges = (
  box: Placement,
  other: Placement
): ReadonlyArray<boolean> => [
  other.x >= box.x + box.w,
  other.y >= box.y + box.d,
  other.x + other.w <= box.x,
  other.y + other.d <= box.y,
];

export interface AreaEnd {
  readonly placement: Placement;
  readonly shape: Shape;
}

const areaMargin = 1.5;

export const routeArea = (from: AreaEnd, to: AreaEnd): ScreenRect => {
  const points = [
    ...boxOutline(from.placement, from.shape),
    ...boxOutline(to.placement, to.shape),
  ];

  const margin = areaMargin * gridOnScreen;

  return {
    bottom: Math.max(...Arr.map(points, ({ sy }) => sy)) + margin,
    left: Math.min(...Arr.map(points, ({ sx }) => sx)) - margin,
    right: Math.max(...Arr.map(points, ({ sx }) => sx)) + margin,
    top: Math.min(...Arr.map(points, ({ sy }) => sy)) - margin,
  };
};

export const outsideArea = (area: ScreenRect, point: ScreenPoint) =>
  (Math.max(area.left - point.sx, 0, point.sx - area.right) +
    Math.max(area.top - point.sy, 0, point.sy - area.bottom)) /
  gridOnScreen;

export interface EndOn {
  readonly edge: number;
  readonly head: boolean;
}

const headWidth = 0.49;

const startWidth = 0.14;

const cornerMargin = 0.5;

const fitsOnEdge = (
  length: number,
  ends: ReadonlyArray<boolean>,
  extra: boolean
) => {
  const widths = Arr.sort(
    Arr.map([...ends, extra], (head) => (head ? headWidth : startWidth)),
    Order.Number
  );

  const [narrowest = 0, next = 0] = widths;

  const room =
    widths.length < 2
      ? 0
      : Arr.reduce(widths, 0, (sum, width) => sum + width) -
        (narrowest + next) / 2;

  const span = length < 1 ? length : length - 2 * cornerMargin;

  return room <= span + 1e-9;
};

export const facingEdgesFull = (
  box: Placement,
  other: Placement,
  {
    extra,
    taken,
  }: { readonly extra: boolean; readonly taken: ReadonlyArray<EndOn> }
) =>
  Arr.every(
    Arr.map(facingEdges(box, other), (faces, edge) => ({ edge, faces })),
    ({ edge, faces }) => {
      const length = edge % 2 === 0 ? box.d : box.w;

      const heads = Arr.map(
        Arr.filter(taken, (end) => end.edge === edge),
        ({ head }) => head
      );

      return !faces || !fitsOnEdge(length, heads, extra);
    }
  );
