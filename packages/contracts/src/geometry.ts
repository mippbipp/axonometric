import { Array as Arr, Order } from "effect";
import { dual } from "effect/Function";

import type { ScreenPoint, ScreenRect } from "./iso.ts";

export interface Segment {
  readonly end: ScreenPoint;
  readonly start: ScreenPoint;
}

export interface Interval {
  readonly from: number;
  readonly to: number;
}

const tolerance = 1e-6;

export const tiny = 1e-9;

export const emptyRect: ScreenRect = { bottom: 0, left: 0, right: 0, top: 0 };

const slideStep = 6;

export const slideOffsets = (reach: number): ReadonlyArray<number> => {
  const steps = Math.floor(reach / slideStep);

  return Arr.sort(
    Arr.map(Arr.range(-steps, steps), (step) => step * slideStep),
    Order.mapInput(Order.Number, Math.abs)
  );
};

/** A rect's corners, clockwise from the top left. */
export const rectPolygon = (rect: ScreenRect): ReadonlyArray<ScreenPoint> => [
  { sx: rect.left, sy: rect.top },
  { sx: rect.right, sy: rect.top },
  { sx: rect.right, sy: rect.bottom },
  { sx: rect.left, sy: rect.bottom },
];

export const boundsOfPoints = (
  points: ReadonlyArray<ScreenPoint>
): ScreenRect => {
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = Number.NEGATIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;

  for (const { sx, sy } of points) {
    left = Math.min(left, sx);
    top = Math.min(top, sy);
    right = Math.max(right, sx);
    bottom = Math.max(bottom, sy);
  }

  return { bottom, left, right, top };
};

export const growRect: {
  (by: number): (rect: ScreenRect) => ScreenRect;
  (rect: ScreenRect, by: number): ScreenRect;
} = dual(2, (rect: ScreenRect, by: number): ScreenRect => ({
  bottom: rect.bottom + by,
  left: rect.left - by,
  right: rect.right + by,
  top: rect.top - by,
}));

const origin: ScreenPoint = { sx: 0, sy: 0 };

const extentAlong = (
  polygon: ReadonlyArray<ScreenPoint>,
  { ax, ay }: { readonly ax: number; readonly ay: number }
) => {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;

  for (const { sx, sy } of polygon) {
    const along = sx * ax + sy * ay;

    min = Math.min(min, along);
    max = Math.max(max, along);
  }

  return { max, min };
};

const separatedByEdgeOf = (
  edges: ReadonlyArray<ScreenPoint>,
  a: ReadonlyArray<ScreenPoint>,
  b: ReadonlyArray<ScreenPoint>
) => {
  for (let index = 0; index < edges.length; index += 1) {
    const point = edges[index] ?? origin;
    const next = edges[(index + 1) % edges.length] ?? point;
    const axis = { ax: next.sy - point.sy, ay: point.sx - next.sx };
    const slack = Math.hypot(axis.ax, axis.ay) * tolerance;
    const first = extentAlong(a, axis);
    const second = extentAlong(b, axis);

    if (!(first.min < second.max - slack && second.min < first.max - slack)) {
      return true;
    }
  }

  return false;
};

export const convexOverlap: {
  (b: ReadonlyArray<ScreenPoint>): (a: ReadonlyArray<ScreenPoint>) => boolean;
  (a: ReadonlyArray<ScreenPoint>, b: ReadonlyArray<ScreenPoint>): boolean;
} = dual(
  2,
  (a: ReadonlyArray<ScreenPoint>, b: ReadonlyArray<ScreenPoint>) =>
    !separatedByEdgeOf(a, a, b) && !separatedByEdgeOf(b, a, b)
);

export const clipToConvex: {
  (
    polygon: ReadonlyArray<ScreenPoint>
  ): (segment: Segment) => Interval | undefined;
  (segment: Segment, polygon: ReadonlyArray<ScreenPoint>): Interval | undefined;
} = dual(
  2,
  (
    segment: Segment,
    polygon: ReadonlyArray<ScreenPoint>
  ): Interval | undefined => {
    let cx = 0;
    let cy = 0;

    for (const { sx, sy } of polygon) {
      cx += sx;
      cy += sy;
    }

    cx /= polygon.length;
    cy /= polygon.length;

    let from = 0;
    let to = 1;

    for (let index = 0; index < polygon.length; index += 1) {
      const start = polygon[index] ?? origin;
      const end = polygon[(index + 1) % polygon.length] ?? start;
      const nx = end.sy - start.sy;
      const ny = start.sx - end.sx;

      const along = (sx: number, sy: number) =>
        nx * (sx - start.sx) + ny * (sy - start.sy);

      const inwards = along(cx, cy) > 0 ? 1 : -1;
      const offset = inwards * along(segment.start.sx, segment.start.sy);
      const rate = inwards * along(segment.end.sx, segment.end.sy) - offset;

      if (rate === 0) {
        if (offset <= 0) {
          return undefined;
        }
      } else if (rate > 0) {
        from = Math.max(from, -offset / rate);
      } else {
        to = Math.min(to, -offset / rate);
      }
    }

    return from < to ? { from, to } : undefined;
  }
);

export const segmentLength = ({ end, start }: Segment) =>
  Math.hypot(end.sx - start.sx, end.sy - start.sy);

/** The straight pieces of a polyline, in order. */
export const segmentsOf = (
  points: ReadonlyArray<ScreenPoint>
): ReadonlyArray<Segment & { readonly index: number }> =>
  Arr.flatMap(points, (start, index) => {
    const end = points[index + 1];

    return end === undefined ? [] : [{ end, index, start }];
  });

export const segmentCrosses: {
  (polygon: ReadonlyArray<ScreenPoint>): (segment: Segment) => boolean;
  (segment: Segment, polygon: ReadonlyArray<ScreenPoint>): boolean;
} = dual(2, (segment: Segment, polygon: ReadonlyArray<ScreenPoint>) => {
  const inside = clipToConvex(segment, polygon);

  return (
    inside !== undefined &&
    (inside.to - inside.from) * segmentLength(segment) > 0.5
  );
});

export const lerp = ({
  from,
  t,
  to,
}: {
  readonly from: ScreenPoint;
  readonly t: number;
  readonly to: ScreenPoint;
}): ScreenPoint => ({
  sx: from.sx + (to.sx - from.sx) * t,
  sy: from.sy + (to.sy - from.sy) * t,
});

const distanceToRect = (rect: ScreenRect, { sx, sy }: ScreenPoint) =>
  Math.hypot(
    Math.max(rect.left - sx, 0, sx - rect.right),
    Math.max(rect.top - sy, 0, sy - rect.bottom)
  );

/**
 * How far apart a rect and a convex polygon are: the gap between their
 * nearest points, 0 where they overlap.
 */
export const gapBetween: {
  (polygon: ReadonlyArray<ScreenPoint>): (rect: ScreenRect) => number;
  (rect: ScreenRect, polygon: ReadonlyArray<ScreenPoint>): number;
} = dual(2, (rect: ScreenRect, polygon: ReadonlyArray<ScreenPoint>) => {
  if (convexOverlap(rectPolygon(rect), polygon)) {
    return 0;
  }

  const ring = [...polygon, ...Arr.take(polygon, 1)];

  return Math.min(
    ...Arr.map(rectPolygon(rect), (corner) => distanceToPolyline(ring, corner)),
    ...Arr.map(polygon, (corner) => distanceToRect(rect, corner))
  );
});

export const distanceToPolyline: {
  (point: ScreenPoint): (points: ReadonlyArray<ScreenPoint>) => number;
  (points: ReadonlyArray<ScreenPoint>, point: ScreenPoint): number;
} = dual(2, (points: ReadonlyArray<ScreenPoint>, point: ScreenPoint) => {
  let best = Number.POSITIVE_INFINITY;

  for (let index = 0; index + 1 < points.length; index += 1) {
    const start = points[index] ?? origin;
    const end = points[index + 1] ?? start;
    const dx = end.sx - start.sx;
    const dy = end.sy - start.sy;
    const length = dx * dx + dy * dy;

    const t =
      length === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((point.sx - start.sx) * dx + (point.sy - start.sy) * dy) / length
            )
          );

    best = Math.min(
      best,
      Math.hypot(point.sx - (start.sx + dx * t), point.sy - (start.sy + dy * t))
    );
  }

  return best;
});
