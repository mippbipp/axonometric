import { Array as Arr, Option, Order } from "effect";

import { endRange } from "./ends.ts";
import { routeCorners } from "./lanes.ts";
import { onOutline } from "./layout-checks.ts";
import type { GridPoint, Placement } from "./layout.ts";

/**
 * A route's ends and bends, in grid units: repeated points and points in a
 * straight line are dropped. A segment of a route is the stretch between two
 * neighbouring vertices, and `dragSegment` counts segments this way.
 */
export const routeVertices = (
  points: ReadonlyArray<GridPoint>
): ReadonlyArray<GridPoint> =>
  Arr.map(routeCorners(points), ({ x, y }) => ({ x: x / 2, y: y / 2 }));

type Axis = "x" | "y";

const crossAxis = (axis: Axis): Axis => (axis === "x" ? "y" : "x");

const axisOf = (a: GridPoint, b: GridPoint): Axis => (a.y === b.y ? "x" : "y");

const startOf = (box: Placement, axis: Axis) => (axis === "x" ? box.x : box.y);

const sizeOf = (box: Placement, axis: Axis) => (axis === "x" ? box.w : box.d);

const pointAt = (axis: Axis, along: number, across: number): GridPoint =>
  axis === "x" ? { x: along, y: across } : { x: across, y: along };

const withCoordinate = (
  point: GridPoint,
  axis: Axis,
  value: number
): GridPoint =>
  axis === "x" ? { ...point, x: value } : { ...point, y: value };

const stubLength = 0.5;

const snapHalf = (value: number) =>
  Math.sign(value) * (Math.round(Math.abs(value) * 2) / 2);

interface Lateral {
  readonly high: number;
  readonly low: number;
}

interface Meeting {
  readonly edge: number;
  readonly lateral: Lateral;
  readonly out: 1 | -1;
}

const meetingOf = (box: Placement, axis: Axis, coordinate: number): Meeting => {
  const low = startOf(box, axis);
  const high = low + sizeOf(box, axis);
  const across = crossAxis(axis);
  const range = endRange(sizeOf(box, across));
  const near = Math.abs(coordinate - low) <= Math.abs(coordinate - high);

  return {
    edge: near ? low : high,
    lateral: {
      high: startOf(box, across) + range.high,
      low: startOf(box, across) + range.low,
    },
    out: near ? -1 : 1,
  };
};

const unbounded: Lateral = { high: Infinity, low: -Infinity };

const clamp = (value: number, { high, low }: Lateral) =>
  Math.min(Math.max(value, low), high);

const outside = (value: number, { high, low }: Lateral) =>
  value < low || value > high;

const pushedOut = (value: number, { edge, out }: Meeting) =>
  out > 0
    ? Math.max(value, edge + stubLength)
    : Math.min(value, edge - stubLength);

export interface RouteEnds {
  readonly from: Placement;
  readonly to: Placement;
}

interface EndLegs {
  readonly before: GridPoint;
  readonly first: GridPoint;
  readonly last: GridPoint;
  readonly second: GridPoint;
}

const endLegsOf = (vertices: ReadonlyArray<GridPoint>): EndLegs | undefined => {
  const [first, second] = vertices;
  const last = vertices.at(-1);
  const before = vertices.at(-2);

  return first === undefined ||
    second === undefined ||
    last === undefined ||
    before === undefined
    ? undefined
    : { before, first, last, second };
};

interface Keeping {
  readonly endAxis: Axis;
  readonly ends: RouteEnds;
  readonly entry: Meeting;
  readonly exit: Meeting;
  readonly startAxis: Axis;
}

const keeps = (
  vertices: ReadonlyArray<GridPoint>,
  { endAxis, ends, entry, exit, startAxis }: Keeping
) => {
  const legs = endLegsOf(vertices);

  if (legs === undefined) {
    return false;
  }

  const { before, first, last, second } = legs;

  return (
    onOutline(first, ends.from) &&
    onOutline(last, ends.to) &&
    second[crossAxis(startAxis)] === first[crossAxis(startAxis)] &&
    (second[startAxis] - first[startAxis]) * exit.out >= stubLength &&
    before[crossAxis(endAxis)] === last[crossAxis(endAxis)] &&
    (before[endAxis] - last[endAxis]) * entry.out >= stubLength
  );
};

interface Anatomy {
  readonly endAxis: Axis;
  readonly entry: Meeting;
  readonly exit: Meeting;
  readonly startAxis: Axis;
  readonly vertices: ReadonlyArray<GridPoint>;
}

const anatomyOf = (
  vertices: ReadonlyArray<GridPoint>,
  ends: RouteEnds
): Anatomy | undefined => {
  const legs = endLegsOf(vertices);

  if (legs === undefined) {
    return undefined;
  }

  const { before, first, last, second } = legs;
  const startAxis = axisOf(first, second);
  const endAxis = axisOf(before, last);

  return {
    endAxis,
    entry: meetingOf(ends.to, endAxis, last[endAxis]),
    exit: meetingOf(ends.from, startAxis, first[startAxis]),
    startAxis,
    vertices,
  };
};

const withSegmentAt = ({
  line,
  moves,
  segment,
  vertices,
}: {
  readonly line: number;
  readonly moves: Axis;
  readonly segment: number;
  readonly vertices: ReadonlyArray<GridPoint>;
}) =>
  Arr.map(vertices, (vertex, index) =>
    index === segment || index === segment + 1
      ? withCoordinate(vertex, moves, line)
      : vertex
  );

const jogged = ({
  anatomy,
  jogs,
  line,
  moved,
}: {
  readonly anatomy: Anatomy;
  readonly jogs: { readonly end: boolean; readonly start: boolean };
  readonly line: number;
  readonly moved: ReadonlyArray<GridPoint>;
}) =>
  Arr.flatMap(moved, (vertex, index) => {
    const { endAxis, entry, exit, startAxis } = anatomy;

    if (index === 0 && jogs.start) {
      const along = exit.edge + exit.out * stubLength;
      const held = clamp(line, exit.lateral);

      return [
        pointAt(startAxis, exit.edge, held),
        pointAt(startAxis, along, held),
        pointAt(startAxis, along, line),
      ];
    }

    if (index === moved.length - 1 && jogs.end) {
      const along = entry.edge + entry.out * stubLength;
      const held = clamp(line, entry.lateral);

      return [
        pointAt(endAxis, along, line),
        pointAt(endAxis, along, held),
        pointAt(endAxis, entry.edge, held),
      ];
    }

    return [vertex];
  });

/**
 * The route after dragging one segment of it by `offset` on the ground,
 * square to the segment. `segment` counts along `routeVertices(points)`. The
 * offset snaps to half units. The segments either side stretch to stay joined
 * to it, and a segment dragged in line with its neighbours merges with them.
 *
 * Both ends stay on their footprints, as `check` requires:
 *
 * - The leg that leaves the source and the leg that enters the target keep
 *   at least half a unit straight out of or into the footprint, so a bend
 *   can't be pulled back through the box. A segment next to one stops there.
 * - Dragging the first or last segment slides its end along the footprint's
 *   edge, clear of the corners. Dragged further, the end stays at the limit
 *   and the route jogs half a unit out and across to the segment.
 * - Where the two footprints leave no room for that jog, the segment stops
 *   at the limit.
 *
 * Returns the route unchanged when nothing can be dragged: a segment that
 * isn't there, an offset that snaps to nothing, or a route that doesn't
 * start and end on the footprints to begin with.
 */
export const dragSegment = ({
  ends,
  offset,
  points,
  segment,
}: {
  readonly ends: RouteEnds;
  readonly offset: number;
  readonly points: ReadonlyArray<GridPoint>;
  readonly segment: number;
}): ReadonlyArray<GridPoint> => {
  const vertices = routeVertices(points);
  const delta = snapHalf(offset);
  const anatomy = anatomyOf(vertices, ends);
  const start = vertices[segment];
  const finish = vertices[segment + 1];

  if (
    delta === 0 ||
    !Number.isInteger(segment) ||
    anatomy === undefined ||
    start === undefined ||
    finish === undefined
  ) {
    return vertices;
  }

  const { endAxis, entry, exit, startAxis } = anatomy;
  const legs = vertices.length - 1;
  const moves = crossAxis(axisOf(start, finish));

  const pushed = [
    ...(segment === 1 ? [exit] : []),
    ...(segment === legs - 2 ? [entry] : []),
  ];

  const line = Arr.reduce(pushed, start[moves] + delta, pushedOut);
  const moved = withSegmentAt({ line, moves, segment, vertices });
  const slidesStart = segment === 0;
  const slidesEnd = segment === legs - 1;

  const jogs = {
    end: slidesEnd && outside(line, entry.lateral),
    start: slidesStart && outside(line, exit.lateral),
  };

  const room =
    legs > 1 || (entry.edge - exit.edge) * exit.out >= 2 * stubLength;

  const stoppedAt = clamp(
    clamp(line, slidesEnd ? entry.lateral : unbounded),
    slidesStart ? exit.lateral : unbounded
  );

  const stopped = withSegmentAt({
    line: stoppedAt,
    moves,
    segment,
    vertices,
  });

  const candidates =
    (jogs.start || jogs.end) && room
      ? [jogged({ anatomy, jogs, line, moved }), stopped]
      : [stopped];

  const keeping: Keeping = { endAxis, ends, entry, exit, startAxis };

  return (
    Arr.findFirst(Arr.map(candidates, routeVertices), (next) =>
      keeps(next, keeping)
    ).pipe(Option.getOrUndefined) ?? vertices
  );
};

export interface SegmentGuide {
  readonly axis: Axis;
  readonly from: GridPoint;
  readonly to: GridPoint;
}

const laneReach = 1;

const alongOf = (guide: SegmentGuide) => {
  const a = guide.from[guide.axis];
  const b = guide.to[guide.axis];

  return { high: Math.max(a, b), low: Math.min(a, b) };
};

const overlapOf = (a: SegmentGuide, b: SegmentGuide) => {
  const first = alongOf(a);
  const second = alongOf(b);

  return Math.min(first.high, second.high) - Math.max(first.low, second.low);
};

const guideAcross = (guide: SegmentGuide) => guide.from[crossAxis(guide.axis)];

/**
 * For each segment of `route`, in `routeVertices` order, the stretch of
 * `drawn` that draws it. A view draws a route moved sideways into a lane
 * where it shares a grid line with another, so the line to point at is the
 * drawn leg that runs the same way, overlaps the segment most and lies
 * within a lane of it. A segment with no such leg is drawn where the route
 * is.
 */
export const segmentGuides = ({
  drawn,
  route,
}: {
  readonly drawn: ReadonlyArray<GridPoint>;
  readonly route: ReadonlyArray<GridPoint>;
}): ReadonlyArray<SegmentGuide> => {
  const vertices = routeVertices(route);

  const legs = Arr.flatMap(
    drawn,
    (from, index): ReadonlyArray<SegmentGuide> => {
      const to = drawn[index + 1];

      return to === undefined || (from.x === to.x && from.y === to.y)
        ? []
        : [{ axis: axisOf(from, to), from, to }];
    }
  );

  return Arr.flatMap(vertices, (from, index): ReadonlyArray<SegmentGuide> => {
    const to = vertices[index + 1];

    if (to === undefined) {
      return [];
    }

    const own: SegmentGuide = { axis: axisOf(from, to), from, to };

    const near = Arr.filter(
      legs,
      (leg) =>
        leg.axis === own.axis &&
        overlapOf(leg, own) > 0 &&
        Math.abs(guideAcross(leg) - guideAcross(own)) <= laneReach
    );

    const best = Arr.sort(
      near,
      Order.combine(
        Order.mapInput(
          Order.Number,
          (leg: SegmentGuide) => -overlapOf(leg, own)
        ),
        Order.mapInput(Order.Number, (leg: SegmentGuide) =>
          Math.abs(guideAcross(leg) - guideAcross(own))
        )
      )
    );

    return [best[0] ?? own];
  });
};
