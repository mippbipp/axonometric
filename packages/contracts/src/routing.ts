import { Array as Arr, Option, Order, Record as Rec } from "effect";
import { dual } from "effect/Function";

import { fitsEdge } from "./ends.ts";
import {
  boundsOfPoints,
  clipToConvex,
  distanceToPolyline,
  growRect,
  rectPolygon,
} from "./geometry.ts";
import {
  boxOutline,
  gridOnScreen,
  nameTagRect,
  nameTagText,
  project,
} from "./iso.ts";
import type { ScreenPoint, ScreenRect } from "./iso.ts";
import type { GridPoint, Layout, Placement } from "./layout.ts";
import type { Hop, MapData, Shape } from "./map-data.ts";
import { zonesOf } from "./zones.ts";

/** Where a hop runs on the ground, from one footprint's edge to the other's. */
export interface HopRoute {
  /**
   * The ids of the structures, other than the hop's ends, whose footprints
   * the route runs under or along, in data.mjs order. Empty when the route
   * is clear.
   */
  readonly crosses: ReadonlyArray<string>;
  /** Whether the points come from a route override in `layout.json`. */
  readonly overridden: boolean;
  /**
   * The route's ends and bends, in grid units on half units. Every leg runs
   * along x or y.
   */
  readonly points: ReadonlyArray<GridPoint>;
  /**
   * Whether the route is longer than `routeCap` allows for the distance
   * between its ends, because nothing shorter gets through.
   */
  readonly tooLong: boolean;
}

const routeCap = (distance: number) => 1.5 * distance + 1;

export const routeLength = (points: ReadonlyArray<GridPoint>) => {
  const legs = Arr.reduce(
    points,
    { last: points[0], length: 0 },
    (sum, point) => ({
      last: point,
      length:
        sum.last === undefined
          ? 0
          : sum.length +
            Math.abs(point.x - sum.last.x) +
            Math.abs(point.y - sum.last.y),
    })
  );

  const [first] = points;
  const last = points.at(-1);

  return {
    distance:
      first === undefined || last === undefined
        ? 0
        : Math.abs(last.x - first.x) + Math.abs(last.y - first.y),
    length: legs.length,
  };
};

const scale = 2;

const margin = 4;

const stepCost = 1;

const bendCost = 240;

const bendStrayCost = 60;

const bendLineCost = 4;

const areaMargin = 1.5;

interface AreaEnd {
  readonly placement: Placement;
  readonly shape: Shape;
}

const routeArea: {
  (to: AreaEnd): (from: AreaEnd) => ScreenRect;
  (from: AreaEnd, to: AreaEnd): ScreenRect;
} = dual(2, (from: AreaEnd, to: AreaEnd): ScreenRect =>
  growRect(
    boundsOfPoints([
      ...boxOutline(from.placement, from.shape),
      ...boxOutline(to.placement, to.shape),
    ]),
    areaMargin * gridOnScreen
  )
);

const outsideArea: {
  (point: ScreenPoint): (area: ScreenRect) => number;
  (area: ScreenRect, point: ScreenPoint): number;
} = dual(
  2,
  (area: ScreenRect, point: ScreenPoint) =>
    (Math.max(area.left - point.sx, 0, point.sx - area.right) +
      Math.max(area.top - point.sy, 0, point.sy - area.bottom)) /
    gridOnScreen
);

const sharedStepCost = 1;

const strangerStepCost = 20;

const pairPointCost = 8;

const edgeCosts = {
  facingAside: 2,
  facingAway: 600,
  facingBack: 100,
  full: 800,
  hidden: 40,
  perEnd: 6,
} as const;

const backEndCost = 16;

const siblingCrossCost = 40;

const zoneStepCost = 100;

const zoneLineCost = 1e4;

const cornerCost = 1e4;

const offCentreCost = 0.25;

const crossCost = 1e6;

const tagCost = 1e4;

export const routingCosts = {
  backEndCost,
  bendCost,
  bendLineCost,
  bendStrayCost,
  cornerCost,
  crossCost,
  edgeCosts,
  offCentreCost,
  pairPointCost,
  sharedStepCost,
  siblingCrossCost,
  stepCost,
  strangerStepCost,
  tagCost,
  zoneLineCost,
  zoneStepCost,
};

const stubLengths = [2, 1] as const;

const tagMargin = 3;

interface Box {
  readonly group: string;
  readonly id: string;
  readonly placement: Placement;
  readonly shape: Shape;
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

const toBox = (
  {
    group,
    id,
    shape = "box",
  }: { readonly group: string; readonly id: string; readonly shape?: Shape },
  placement: Placement
): Box => ({
  group,
  id,
  placement,
  shape,
  x0: placement.x * scale,
  x1: (placement.x + placement.w) * scale,
  y0: placement.y * scale,
  y1: (placement.y + placement.d) * scale,
});

const stepTouches = (
  box: Box,
  a: { readonly x: number; readonly y: number },
  b: { readonly x: number; readonly y: number }
) => {
  const mx = (a.x + b.x) / 2;
  const my = (a.y + b.y) / 2;

  return mx >= box.x0 && mx <= box.x1 && my >= box.y0 && my <= box.y1;
};

const stepsAlong = (points: ReadonlyArray<{ x: number; y: number }>) =>
  Arr.flatMap(points, (start, index) => {
    const end = points[index + 1];

    if (end === undefined) {
      return [];
    }

    const stepX = Math.sign(end.x - start.x);
    const stepY = Math.sign(end.y - start.y);

    const count = Math.max(
      Math.abs(end.x - start.x),
      Math.abs(end.y - start.y)
    );

    return Arr.map(Arr.range(1, count), (step) => ({
      a: { x: start.x + stepX * (step - 1), y: start.y + stepY * (step - 1) },
      b: { x: start.x + stepX * step, y: start.y + stepY * step },
    }));
  });

const toHalfUnits = (point: GridPoint) => ({
  x: point.x * scale,
  y: point.y * scale,
});

const crossesOf = (
  boxes: ReadonlyArray<Box>,
  ends: ReadonlySet<string>,
  points: ReadonlyArray<{ x: number; y: number }>
) => {
  const steps = stepsAlong(points);

  return Arr.flatMap(boxes, (box) =>
    !ends.has(box.id) && Arr.some(steps, ({ a, b }) => stepTouches(box, a, b))
      ? [box.id]
      : []
  );
};

interface Queued {
  readonly f: number;
  readonly seq: number;
  readonly state: number;
}

const queuedFirst = (a: Queued, b: Queued) =>
  a.f < b.f || (a.f === b.f && a.seq < b.seq);

const makeQueue = () => {
  const items: Array<Queued> = [];
  let seq = 0;

  const swap = (i: number, j: number) => {
    const a = items[i];
    const b = items[j];

    if (a !== undefined && b !== undefined) {
      items[i] = b;
      items[j] = a;
    }
  };

  const less = (i: number, j: number) => {
    const a = items[i];
    const b = items[j];

    return a !== undefined && b !== undefined && queuedFirst(a, b);
  };

  const push = (state: number, f: number) => {
    items.push({ f, seq, state });
    seq += 1;

    let index = items.length - 1;

    while (index > 0 && less(index, Math.floor((index - 1) / 2))) {
      const parent = Math.floor((index - 1) / 2);

      swap(index, parent);
      index = parent;
    }
  };

  const pop = (): number | undefined => {
    const [top] = items;

    swap(0, items.length - 1);
    items.pop();

    let index = 0;
    let settled = false;

    while (!settled) {
      const left = 2 * index + 1;
      const right = left + 1;
      let smallest = index;

      if (less(left, smallest)) {
        smallest = left;
      }

      if (less(right, smallest)) {
        smallest = right;
      }

      settled = smallest === index;
      swap(index, smallest);
      index = smallest;
    }

    return top?.state;
  };

  return { pop, push, size: () => items.length };
};

const plusX = 0;

const plusY = 1;

const minusX = 2;

const minusY = 3;

const dx = [1, 0, -1, 0] as const;

const dy = [0, 1, 0, -1] as const;

const noDirection = 4;

const directions = 5;

const opposite = (direction: number) => (direction + 2) % 4;

const alongXAxis = (direction: number) => direction % 2 === 0;

interface Grid {
  readonly boxes: ReadonlyArray<Box>;
  readonly corners: ReadonlySet<number>;
  readonly height: number;
  readonly inTags: ReadonlyArray<ReadonlyArray<number> | undefined>;
  readonly inZones: ReadonlyArray<ReadonlyArray<number> | undefined>;
  readonly left: number;
  readonly onZoneLines: ReadonlyArray<ReadonlyArray<number> | undefined>;
  readonly top: number;
  readonly touches: ReadonlyArray<ReadonlyArray<number> | undefined>;
  readonly width: number;
  readonly zones: ReadonlyArray<Box>;
}

const push = (
  lists: Array<Array<number> | undefined>,
  index: number,
  value: number
) => {
  const list = lists[index] ?? [];

  list.push(value);
  lists[index] = list;
};

const stepOnScreen = (x: number, y: number, direction: 0 | 1) => ({
  end: project({
    x: (x + (direction === 0 ? 1 : 0)) / scale,
    y: (y + (direction === 1 ? 1 : 0)) / scale,
  }),
  start: project({ x: x / scale, y: y / scale }),
});

const gridOf = (
  boxes: ReadonlyArray<Box>,
  zones: ReadonlyArray<Box>,
  {
    extra,
    tags,
  }: {
    readonly extra: ReadonlyArray<{ x: number; y: number }>;
    readonly tags: ReadonlyArray<ScreenRect>;
  }
): Grid => {
  const xs = [
    ...Arr.flatMap([...boxes, ...zones], (box) => [box.x0, box.x1]),
    ...Arr.map(extra, (point) => point.x),
  ];

  const ys = [
    ...Arr.flatMap([...boxes, ...zones], (box) => [box.y0, box.y1]),
    ...Arr.map(extra, (point) => point.y),
  ];

  const left = Math.min(0, ...xs) - margin;
  const top = Math.min(0, ...ys) - margin;
  const width = Math.max(0, ...xs) + margin - left + 1;
  const height = Math.max(0, ...ys) + margin - top + 1;
  const touches: Array<Array<number> | undefined> = [];
  const inZones: Array<Array<number> | undefined> = [];
  const inTags: Array<Array<number> | undefined> = [];
  const onZoneLines: Array<Array<number> | undefined> = [];

  const keyOf = (x: number, y: number, direction: 0 | 1) =>
    ((y - top) * width + (x - left)) * 2 + direction;

  Arr.forEach(zones, (zone, zoneIndex) => {
    for (let y = zone.y0 + 1; y < zone.y1; y++) {
      for (let x = zone.x0; x < zone.x1; x++) {
        push(inZones, keyOf(x, y, 0), zoneIndex);
      }
    }

    for (let y = zone.y0; y < zone.y1; y++) {
      for (let x = zone.x0 + 1; x < zone.x1; x++) {
        push(inZones, keyOf(x, y, 1), zoneIndex);
      }
    }
  });

  Arr.forEach(zones, (zone, zoneIndex) => {
    for (let x = zone.x0; x < zone.x1; x++) {
      push(onZoneLines, keyOf(x, zone.y0, 0), zoneIndex);
      push(onZoneLines, keyOf(x, zone.y1, 0), zoneIndex);
    }

    for (let y = zone.y0; y < zone.y1; y++) {
      push(onZoneLines, keyOf(zone.x0, y, 1), zoneIndex);
      push(onZoneLines, keyOf(zone.x1, y, 1), zoneIndex);
    }
  });

  const corners = new Set(
    Arr.flatMap(boxes, (box) =>
      Arr.map(
        [
          [box.x0, box.y0],
          [box.x1, box.y0],
          [box.x0, box.y1],
          [box.x1, box.y1],
        ] as const,
        ([x, y]) => (y - top) * width + (x - left)
      )
    )
  );

  Arr.forEach(boxes, (box, boxIndex) => {
    const mark = (x: number, y: number, direction: 0 | 1) => {
      push(touches, keyOf(x, y, direction), boxIndex);
    };

    for (let y = box.y0; y <= box.y1; y++) {
      for (let x = box.x0; x < box.x1; x++) {
        mark(x, y, 0);
      }
    }

    for (let y = box.y0; y < box.y1; y++) {
      for (let x = box.x0; x <= box.x1; x++) {
        mark(x, y, 1);
      }
    }
  });

  const tagShapes = Arr.map(tags, (tag) =>
    rectPolygon(growRect(tag, tagMargin))
  );

  for (let y = top; y < top + height; y++) {
    for (let x = left; x < left + width; x++) {
      for (const direction of [0, 1] as const) {
        const line = stepOnScreen(x, y, direction);

        Arr.forEach(tagShapes, (shape, tagIndex) => {
          const tag = tags[tagIndex];

          const near =
            tag !== undefined &&
            Math.max(line.start.sx, line.end.sx) >= tag.left - tagMargin &&
            Math.min(line.start.sx, line.end.sx) <= tag.right + tagMargin &&
            Math.max(line.start.sy, line.end.sy) >= tag.top - tagMargin &&
            Math.min(line.start.sy, line.end.sy) <= tag.bottom + tagMargin;

          if (near && clipToConvex(line, shape) !== undefined) {
            push(inTags, keyOf(x, y, direction), tagIndex);
          }
        });
      }
    }
  }

  return {
    boxes,
    corners,
    height,
    inTags,
    inZones,
    left,
    onZoneLines,
    top,
    touches,
    width,
    zones,
  };
};

interface EdgePoint {
  readonly cost: number;
  readonly out: number;
  readonly x: number;
  readonly y: number;
}

const edgeNormals = [
  { sx: 2, sy: 1 },
  { sx: -2, sy: 1 },
  { sx: -2, sy: -1 },
  { sx: 2, sy: -1 },
] as const;

const facingEdges: {
  (other: Placement): (box: Placement) => ReadonlyArray<boolean>;
  (box: Placement, other: Placement): ReadonlyArray<boolean>;
} = dual(2, (box: Placement, other: Placement): ReadonlyArray<boolean> => [
  other.x >= box.x + box.w,
  other.y >= box.y + box.d,
  other.x + other.w <= box.x,
  other.y + other.d <= box.y,
]);

const placementOf = (box: Box): Placement => ({
  d: (box.y1 - box.y0) / scale,
  w: (box.x1 - box.x0) / scale,
  x: box.x0 / scale,
  y: box.y0 / scale,
});

const facingOf = (box: Box, other: Box): ReadonlyArray<number> => {
  const gx = (other.x0 + other.x1 - box.x0 - box.x1) / 2;
  const gy = (other.y0 + other.y1 - box.y0 - box.y1) / 2;
  const toward = { sx: gx - gy, sy: (gx + gy) / 2 };

  const scores = Arr.map(
    edgeNormals,
    (normal) => normal.sx * toward.sx + normal.sy * toward.sy
  );

  const ranked = Arr.sort(
    Arr.range(0, 3),
    Order.mapInput(Order.Number, (edge: number) => -(scores[edge] ?? 0))
  );

  const faces = facingEdges(placementOf(box), placementOf(other));

  const costOf = (edge: number) => {
    if (faces[edge] !== true) {
      return (
        edgeCosts.facingAway +
        (faces[(edge + 2) % 4] === true ? edgeCosts.facingBack : 0)
      );
    }

    return ranked.indexOf(edge) === 0 ? 0 : edgeCosts.facingAside;
  };

  return Arr.map(Arr.range(0, 3), costOf);
};

const edgeKey = (id: string, out: number) => `${id}:${out}`;

type EndKind = "heads" | "starts";

const crowded = (usage: Usage, box: Box, kind: EndKind) => (out: number) => {
  const placed = usage.edgeEnds.get(edgeKey(box.id, out)) ?? {
    heads: 0,
    starts: 0,
  };

  const length = (alongXAxis(out) ? box.y1 - box.y0 : box.x1 - box.x0) / scale;

  const fits = fitsEdge(length, { ...placed, [kind]: placed[kind] + 1 });

  return (
    (fits ? 0 : edgeCosts.full) +
    edgeCosts.perEnd * (placed.heads + placed.starts)
  );
};

interface EdgeOptions {
  readonly backCost?: number;
  readonly extra?: (out: number) => number;
}

const alongEdge = (start: number, end: number, corners: boolean) =>
  end - start >= 2 && !corners
    ? Arr.range(start + 1, end - 1)
    : Arr.range(start, end);

const overlapping = (a: Box, b: Box) =>
  a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

const edgePoints = (
  box: Box,
  other: Box,
  { backCost = 0, extra = () => 0 }: EdgeOptions = {}
): ReadonlyArray<EdgePoint> => {
  const midX = (box.x0 + box.x1) / 2;
  const midY = (box.y0 + box.y1) / 2;
  const facing = facingOf(box, other);
  const corners = overlapping(box, other);

  const costOf = (out: number) =>
    (facing[out] ?? 0) +
    (out === minusX || out === minusY ? backCost + edgeCosts.hidden : 0) +
    extra(out);

  return [
    ...Arr.map(alongEdge(box.x0, box.x1, corners), (x) => ({
      cost: costOf(plusY) + offCentreCost * Math.abs(x - midX),
      out: plusY,
      x,
      y: box.y1,
    })),
    ...Arr.map(alongEdge(box.y0, box.y1, corners), (y) => ({
      cost: costOf(plusX) + offCentreCost * Math.abs(y - midY),
      out: plusX,
      x: box.x1,
      y,
    })),
    ...Arr.map(alongEdge(box.x0, box.x1, corners), (x) => ({
      cost: costOf(minusY) + offCentreCost * Math.abs(x - midX),
      out: minusY,
      x,
      y: box.y0,
    })),
    ...Arr.map(alongEdge(box.y0, box.y1, corners), (y) => ({
      cost: costOf(minusX) + offCentreCost * Math.abs(y - midY),
      out: minusX,
      x: box.x0,
      y,
    })),
  ];
};

const distanceTo = (
  box: Box,
  { x, y }: { readonly x: number; readonly y: number }
) => Math.max(box.x0 - x, 0, x - box.x1) + Math.max(box.y0 - y, 0, y - box.y1);

interface Usage {
  readonly axes: Map<string, Map<number, number>>;
  readonly edgeEnds: Map<string, { heads: number; starts: number }>;
  readonly pairs: Map<
    string,
    { readonly points: Set<number>; readonly steps: Set<number> }
  >;
  readonly routes: Array<{
    readonly ends: ReadonlyArray<string>;
    readonly points: ReadonlyMap<number, number>;
    readonly steps: ReadonlySet<number>;
  }>;
  readonly steps: Set<number>;
}

const pairKey = (a: string, b: string) => {
  const [first, second] = a < b ? [a, b] : [b, a];

  // oxlint-disable-next-line effecttsgo/global-json -- a map key of two strings, never decoded
  return JSON.stringify([first, second]);
};

const pairUsage = (usage: Usage, key: string) => {
  const existing = usage.pairs.get(key);

  if (existing !== undefined) {
    return existing;
  }

  const created = { points: new Set<number>(), steps: new Set<number>() };

  usage.pairs.set(key, created);

  return created;
};

interface Cell {
  readonly x: number;
  readonly y: number;
}

const pointIndex = (grid: Grid, { x, y }: Cell) =>
  (y - grid.top) * grid.width + (x - grid.left);

const stepKey = (grid: Grid, from: Cell, direction: number) =>
  pointIndex(grid, {
    x: direction === minusX ? from.x - 1 : from.x,
    y: direction === minusY ? from.y - 1 : from.y,
  }) *
    2 +
  (direction % 2);

const directionOf = (a: Cell, b: Cell) => {
  if (b.x !== a.x) {
    return b.x > a.x ? plusX : minusX;
  }

  return b.y > a.y ? plusY : minusY;
};

const axesOf = (usage: Usage, structure: string) => {
  const existing = usage.axes.get(structure);

  if (existing !== undefined) {
    return existing;
  }

  const created = new Map<number, number>();

  usage.axes.set(structure, created);

  return created;
};

const countEnd = (
  usage: Usage,
  {
    id,
    kind,
    out,
  }: { readonly id: string; readonly kind: EndKind; readonly out: number },
  by = 1
) => {
  const key = edgeKey(id, out);
  const placed = usage.edgeEnds.get(key) ?? { heads: 0, starts: 0 };

  usage.edgeEnds.set(key, { ...placed, [kind]: placed[kind] + by });
};

const record = (
  grid: Grid,
  {
    ends,
    key,
    usage,
  }: {
    readonly ends: ReadonlyArray<string>;
    readonly key: string;
    readonly usage: Usage;
  },
  points: ReadonlyArray<Cell>
) => {
  const pair = pairUsage(usage, key);
  const maps = Arr.map(ends, (end) => axesOf(usage, end));
  const steps = new Set<number>();
  const passes = new Map<number, number>();

  Arr.forEach(cornersOf(points), (point) => {
    passes.set(pointIndex(grid, point), 3);
  });

  for (const { a, b } of stepsAlong(points)) {
    const step = stepKey(grid, a, directionOf(a, b));
    const axis = alongXAxis(directionOf(a, b)) ? 1 : 2;

    for (const map of maps) {
      for (const point of [pointIndex(grid, a), pointIndex(grid, b)]) {
        map.set(point, (map.get(point) ?? 0) | axis);
      }
    }

    usage.steps.add(step);
    steps.add(step);

    for (const point of [pointIndex(grid, a), pointIndex(grid, b)]) {
      passes.set(point, (passes.get(point) ?? 0) | axis);
    }

    pair.steps.add(step);
    pair.points.add(pointIndex(grid, a));
    pair.points.add(pointIndex(grid, b));
  }

  const corners = cornersOf(points);
  const [first, second] = corners;
  const last = corners.at(-1);
  const before = corners.at(-2);

  if (first !== undefined && second !== undefined) {
    countEnd(usage, {
      id: ends[0] ?? "",
      kind: "starts",
      out: directionOf(first, second),
    });
  }

  if (last !== undefined && before !== undefined) {
    countEnd(usage, {
      id: ends[1] ?? "",
      kind: "heads",
      out: directionOf(last, before),
    });
  }

  usage.routes.push({ ends, points: passes, steps });
};

const cornersOf = (points: ReadonlyArray<Cell>) =>
  Arr.filter(points, (point, index) => {
    const previous = points[index - 1];
    const next = points[index + 1];

    return (
      previous === undefined ||
      next === undefined ||
      (previous.x === point.x) !== (point.x === next.x)
    );
  });

interface Search {
  readonly area: ScreenRect;
  readonly cornersFree: boolean;
  readonly ends: ReadonlySet<string>;
  readonly from: Box;
  readonly grid: Grid;
  readonly groups: ReadonlySet<string>;
  readonly line: readonly [ScreenPoint, ScreenPoint];
  readonly pair: ReturnType<typeof pairUsage>;
  readonly siblings: ReadonlyArray<ReadonlyMap<number, number>>;
  readonly strangers: {
    readonly points: ReadonlyMap<number, number>;
    readonly steps: ReadonlySet<number>;
  };
  readonly to: Box;
  readonly usage: Usage;
  readonly window: Box | undefined;
}

const inside = (grid: Grid, { x, y }: Cell) =>
  x >= grid.left &&
  y >= grid.top &&
  x < grid.left + grid.width &&
  y < grid.top + grid.height;

const stepPrice = (
  search: Search,
  { from, heading }: { readonly from: Cell; readonly heading: number },
  direction: number
): number | undefined => {
  const { grid } = search;

  const next = {
    x: from.x + (dx[direction] ?? 0),
    y: from.y + (dy[direction] ?? 0),
  };

  const step = stepKey(grid, from, direction);
  const touched = grid.touches[step] ?? [];

  const ownEnd = Arr.some(touched, (boxIndex) =>
    search.ends.has(grid.boxes[boxIndex]?.id ?? "")
  );

  const reverse = heading !== noDirection && opposite(heading) === direction;

  const outside =
    search.window !== undefined && distanceTo(search.window, next) > 0;

  const pairStep = search.pair.steps.has(step);

  if (
    !inside(grid, next) ||
    outside ||
    (pairStep && search.window === undefined) ||
    ownEnd ||
    reverse
  ) {
    return undefined;
  }

  const turns = heading !== noDirection && heading !== direction;
  const bend = turns ? bendCost + strayOf(search, from) : 0;
  const nextIndex = pointIndex(grid, next);

  const across = alongXAxis(direction) ? 2 : 1;

  const crossings = Arr.filter(
    search.siblings,
    (map) => ((map.get(nextIndex) ?? 0) & across) !== 0
  ).length;

  const zones = Arr.filter(
    grid.inZones[step] ?? [],
    (zoneIndex) => !search.groups.has(grid.zones[zoneIndex]?.group ?? "")
  ).length;

  return (
    stepCost +
    bend +
    outlinePrice(search, { direction, next: nextIndex, step }) +
    touched.length * crossCost +
    zones * zoneStepCost +
    crossings * siblingCrossCost +
    (grid.inTags[step] ?? []).length * tagCost +
    (search.usage.steps.has(step) ? sharedStepCost : 0) +
    (search.pair.points.has(nextIndex) && search.window === undefined
      ? pairPointCost
      : 0)
  );
};

const outlinePrice = (
  { cornersFree, grid, strangers }: Search,
  {
    direction,
    next,
    step,
  }: {
    readonly direction: number;
    readonly next: number;
    readonly step: number;
  }
) => {
  const stranger =
    strangers.steps.has(step) ||
    ((strangers.points.get(next) ?? 0) & (alongXAxis(direction) ? 1 : 2)) !== 0;

  return (
    (stranger ? strangerStepCost : 0) +
    (cornersFree
      ? 0
      : (grid.onZoneLines[step] ?? []).length * zoneLineCost +
        (grid.corners.has(next) ? cornerCost : 0))
  );
};

const strayOf = (search: Search, cell: Cell) => {
  if (search.window !== undefined) {
    return 0;
  }

  const at = project({ x: cell.x / scale, y: cell.y / scale });
  const fromLine = distanceToPolyline(search.line, at) / gridOnScreen;

  return (
    bendStrayCost * outsideArea(search.area, at) +
    bendLineCost * fromLine * fromLine
  );
};

const screenCentre = (box: Box) =>
  project({
    x: (box.x0 + box.x1) / 2 / scale,
    y: (box.y0 + box.y1) / 2 / scale,
  });

const cellOf = (grid: Grid, state: number): Cell => {
  const point = Math.floor(state / directions);

  return {
    x: (point % grid.width) + grid.left,
    y: Math.floor(point / grid.width) + grid.top,
  };
};

const pathTo = (grid: Grid, parent: Int32Array, state: number) => {
  const path: Array<Cell> = [];

  for (let at = state; at !== -1; at = parent[at] ?? -1) {
    path.push(cellOf(grid, at));
  }

  return Arr.reverse(path);
};

const stepFrom = (cell: Cell, direction: number, count = 1): Cell => ({
  x: cell.x + (dx[direction] ?? 0) * count,
  y: cell.y + (dy[direction] ?? 0) * count,
});

const noPrice = (): number | undefined => 0;

const runPrice = (
  search: Search,
  from: Cell,
  { count, direction }: { readonly count: number; readonly direction: number }
) =>
  Arr.reduce(Arr.range(0, count - 1), noPrice(), (sum, step) => {
    const price = stepPrice(
      search,
      { from: stepFrom(from, direction, step), heading: direction },
      direction
    );

    return sum === undefined || price === undefined ? undefined : sum + price;
  });

interface Stub {
  readonly cost: number;
  readonly edge: EdgePoint;
  readonly tip: Cell;
}

const stubsOf = (search: Search, box: Box, other: Box): ReadonlyArray<Stub> =>
  Arr.flatMap(
    edgePoints(box, other, { extra: crowded(search.usage, box, "starts") }),
    (edge) =>
      Arr.flatMap(stubLengths, (count, index) => {
        const price = runPrice(search, edge, { count, direction: edge.out });

        return price === undefined
          ? []
          : [
              {
                cost: edge.cost + price + index * bendCost,
                edge,
                tip: stepFrom(edge, edge.out, count),
              },
            ];
      })
  );

const inwardStubsOf = (
  search: Search,
  box: Box,
  other: Box
): ReadonlyArray<Stub> =>
  Arr.flatMap(
    edgePoints(box, other, {
      backCost: backEndCost,
      extra: crowded(search.usage, box, "heads"),
    }),
    (edge) =>
      Arr.flatMap(stubLengths, (count, index) => {
        const tip = stepFrom(edge, edge.out, count);

        const price = runPrice(search, tip, {
          count,
          direction: opposite(edge.out),
        });

        return price === undefined
          ? []
          : [{ cost: edge.cost + price + index * bendCost, edge, tip }];
      })
  );

interface Finish {
  readonly cost: number;
  readonly state: number;
  readonly stub: Stub;
}

interface Frontier {
  readonly cost: Float64Array;
  readonly done: Uint8Array;
  readonly origin: Map<number, Cell>;
  readonly parent: Int32Array;
  readonly queue: ReturnType<typeof makeQueue>;
}

const strangersOf = (usage: Usage, ends: ReadonlySet<string>) => {
  const steps = new Set<number>();
  const points = new Map<number, number>();

  for (const route of usage.routes) {
    if (!Arr.some(route.ends, (end) => ends.has(end))) {
      for (const step of route.steps) {
        steps.add(step);
      }

      for (const [point, axes] of route.points) {
        points.set(point, (points.get(point) ?? 0) | axes);
      }
    }
  }

  return { points, steps };
};

const searchOf = (
  grid: Grid,
  { key, usage }: { readonly key: string; readonly usage: Usage },
  {
    from,
    to,
    window,
  }: {
    readonly from: Box;
    readonly to: Box;
    readonly window: Box | undefined;
  }
): Search => ({
  area: routeArea(from, to),
  cornersFree: overlapping(from, to),
  ends: new Set([from.id, to.id]),
  from,
  grid,
  groups: new Set([from.group, to.group]),
  line: [screenCentre(from), screenCentre(to)],
  pair: pairUsage(usage, key),
  siblings: Arr.flatMap([from.id, to.id], (id) =>
    Option.toArray(Option.fromNullishOr(usage.axes.get(id)))
  ),
  strangers: strangersOf(usage, new Set([from.id, to.id])),
  to,
  usage,
  window,
});

const goalsOf = (search: Search) => {
  const goals = new Map<number, Array<Stub>>();

  for (const stub of inwardStubsOf(search, search.to, search.from)) {
    const index = pointIndex(search.grid, stub.tip);

    goals.set(index, [...(goals.get(index) ?? []), stub]);
  }

  return goals;
};

const finishFrom = (
  {
    goals,
    search,
  }: {
    readonly goals: ReadonlyMap<number, ReadonlyArray<Stub>>;
    readonly search: Search;
  },
  { g, state }: { readonly g: number; readonly state: number },
  best: Finish | undefined
): Finish | undefined => {
  const heading = state % directions;

  return Arr.reduce(
    goals.get(Math.floor(state / directions)) ?? [],
    best,
    (sofar, stub) => {
      const turn =
        heading === opposite(stub.edge.out)
          ? 0
          : bendCost + strayOf(search, cellOf(search.grid, state));

      const total =
        heading === stub.edge.out
          ? Number.POSITIVE_INFINITY
          : g + stub.cost + turn;

      return sofar === undefined || total < sofar.cost
        ? { cost: total, state, stub }
        : sofar;
    }
  );
};

const expand = (search: Search, frontier: Frontier, state: number) => {
  const { grid, to } = search;
  const heading = state % directions;
  const here = cellOf(grid, state);
  const g = frontier.cost[state] ?? 0;

  for (const direction of [0, 1, 2, 3]) {
    const price = stepPrice(search, { from: here, heading }, direction);
    const next = stepFrom(here, direction);
    const total = g + (price ?? Number.POSITIVE_INFINITY);
    const nextState = pointIndex(grid, next) * directions + direction;

    if (total < (frontier.cost[nextState] ?? Number.POSITIVE_INFINITY)) {
      frontier.cost[nextState] = total;
      frontier.parent[nextState] = state;
      frontier.queue.push(nextState, total + distanceTo(to, next));
    }
  }
};

const routeOf = (grid: Grid, frontier: Frontier, best: Finish) => {
  const path = pathTo(grid, frontier.parent, best.state);
  let seed = best.state;

  while ((frontier.parent[seed] ?? -1) !== -1) {
    seed = frontier.parent[seed] ?? -1;
  }

  const start = frontier.origin.get(seed);

  return cornersOf([
    ...(start === undefined ? [] : [start]),
    ...path,
    { x: best.stub.edge.x, y: best.stub.edge.y },
  ]);
};

const straightAcross = (
  search: Search,
  { from, to }: { readonly from: Box; readonly to: Box }
): ReadonlyArray<Cell> | undefined => {
  const entries = edgePoints(to, from, {
    extra: crowded(search.usage, to, "heads"),
  });

  const targets = new Map(
    Arr.map(entries, (edge) => [`${edge.x},${edge.y},${edge.out}`, edge])
  );

  const straight = Arr.flatMap(stubsOf(search, from, to), (stub) => {
    const end = targets.get(
      `${stub.tip.x},${stub.tip.y},${opposite(stub.edge.out)}`
    );

    return end === undefined ? [] : [{ cost: stub.cost + end.cost, stub }];
  });

  if (!Arr.isReadonlyArrayNonEmpty(straight)) {
    return undefined;
  }

  const { stub } = Arr.min(
    straight,
    Order.mapInput(Order.Number, ({ cost }: (typeof straight)[number]) => cost)
  );

  return [{ x: stub.edge.x, y: stub.edge.y }, stub.tip];
};

const searchRoute = (
  grid: Grid,
  pair: { readonly key: string; readonly usage: Usage },
  ends: {
    readonly from: Box;
    readonly to: Box;
    readonly window: Box | undefined;
  }
): ReadonlyArray<Cell> => {
  const search = searchOf(grid, pair, ends);
  const across = straightAcross(search, ends);

  if (across !== undefined) {
    return across;
  }

  const goals = goalsOf(search);
  const size = grid.width * grid.height * directions;

  const frontier: Frontier = {
    cost: new Float64Array(size).fill(Number.POSITIVE_INFINITY),
    done: new Uint8Array(size),
    origin: new Map(),
    parent: new Int32Array(size).fill(-1),
    queue: makeQueue(),
  };

  for (const stub of stubsOf(search, ends.from, ends.to)) {
    const state = pointIndex(grid, stub.tip) * directions + stub.edge.out;

    if (stub.cost < (frontier.cost[state] ?? Number.POSITIVE_INFINITY)) {
      frontier.cost[state] = stub.cost;
      frontier.origin.set(state, stub.edge);
      frontier.queue.push(state, stub.cost + distanceTo(ends.to, stub.tip));
    }
  }

  let best: Finish | undefined;

  for (
    let state = frontier.queue.pop();
    state !== undefined;
    state = frontier.queue.pop()
  ) {
    const g = frontier.cost[state] ?? 0;
    const bound = g + distanceTo(ends.to, cellOf(grid, state));

    if (best !== undefined && bound >= best.cost) {
      break;
    }

    if (frontier.done[state] !== 1) {
      frontier.done[state] = 1;
      best = finishFrom({ goals, search }, { g, state }, best);
      expand(search, frontier, state);
    }
  }

  return best === undefined ? [] : routeOf(grid, frontier, best);
};

const windowMargin = 4;

const lengthOfCells = (points: ReadonlyArray<Cell>) =>
  routeLength(Arr.map(points, ({ x, y }) => ({ x: x / scale, y: y / scale })));

const withinCap = (points: ReadonlyArray<Cell>) => {
  const { distance, length } = lengthOfCells(points);

  return length <= routeCap(distance);
};

const cappedRoute = (
  grid: Grid,
  pair: { readonly key: string; readonly usage: Usage },
  { from, to }: { readonly from: Box; readonly to: Box }
): ReadonlyArray<Cell> => {
  const free = searchRoute(grid, pair, { from, to, window: undefined });

  if (free.length === 0 || withinCap(free)) {
    return free;
  }

  const tight = searchRoute(grid, pair, {
    from,
    to,
    window: {
      ...from,
      group: "",
      id: "",
      x0: Math.min(from.x0, to.x0) - windowMargin,
      x1: Math.max(from.x1, to.x1) + windowMargin,
      y0: Math.min(from.y0, to.y0) - windowMargin,
      y1: Math.max(from.y1, to.y1) + windowMargin,
    },
  });

  return tight.length > 0 &&
    lengthOfCells(tight).length < lengthOfCells(free).length
    ? tight
    : free;
};

/**
 * Routes every hop whose ends both have a placement. A hop with a route
 * override in `layout.routes` follows it as given. Every other hop gets a
 * route at right angles on the half-unit grid, from the edge of one
 * footprint to the edge of the other, going around every footprint
 * whenever a clear route exists.
 *
 * A route costs its length, a fixed cost per bend, more for each bend
 * outside the screen area its two boxes span, and a little for each bend's
 * distance from the line between them, so routes stay between their boxes
 * as the reader sees them. Each end leaves or enters by an edge facing the
 * other end unless something blocks it, and runs straight out of its box
 * for at least a half unit. Routes keep out of name tags and other groups'
 * zones when they can, stay inside the zones' bounds plus a margin, and
 * hops sharing a structure avoid crossing each other. A route longer than
 * `routeCap` allows is searched again close to its ends.
 *
 * Hops between the same two structures, in either direction, never share a
 * step, so they run side by side. Overrides go first, then the longest
 * hops, then data.mjs order for ties, and the same map always gives the
 * same routes. A hop from a structure to itself gets no route.
 */
export const routeHops: {
  (layout: Layout): (data: MapData) => Readonly<Record<string, HopRoute>>;
  (data: MapData, layout: Layout): Readonly<Record<string, HopRoute>>;
} = dual(
  2,
  (data: MapData, layout: Layout): Readonly<Record<string, HopRoute>> => {
    const boxes = Arr.flatMap(data.structures, (structure) => {
      const placement = layout.structures[structure.id];

      return placement === undefined ? [] : [toBox(structure, placement)];
    });

    const zones = Arr.map(zonesOf({ data, layout }), (zone) =>
      toBox({ group: zone.group.id, id: zone.group.id }, zone.box)
    );

    const byId = new Map(Arr.map(boxes, (box) => [box.id, box]));
    const overrides = layout.routes ?? {};

    const overridePoints = Arr.flatMap(Rec.values(overrides), (points) =>
      Arr.map(points, toHalfUnits)
    );

    const tags = Arr.flatMap(data.structures, (structure) => {
      const placement = layout.structures[structure.id];

      return placement === undefined
        ? []
        : [nameTagRect(placement, nameTagText(structure))];
    });

    const grid = gridOf(boxes, zones, { extra: overridePoints, tags });

    const usage: Usage = {
      axes: new Map(),
      edgeEnds: new Map(),
      pairs: new Map(),
      routes: [],
      steps: new Set(),
    };

    const routes: Record<string, HopRoute> = {};

    const reserved = new Map<string, readonly [string, number, EndKind]>();

    for (const hop of data.hops) {
      const from = byId.get(hop.from);
      const to = byId.get(hop.to);

      if (from !== undefined && to !== undefined && hop.from !== hop.to) {
        for (const [end, box, other, kind] of [
          [`${hop.id}:from`, from, to, "starts"],
          [`${hop.id}:to`, to, from, "heads"],
        ] as const) {
          const faces = facingEdges(placementOf(box), placementOf(other));
          const only = faces.indexOf(true);

          if (Arr.filter(faces, Boolean).length === 1) {
            countEnd(usage, { id: box.id, kind, out: only });
            reserved.set(end, [box.id, only, kind]);
          }
        }
      }
    }

    const release = (hop: Hop) => {
      for (const end of [`${hop.id}:from`, `${hop.id}:to`]) {
        const held = reserved.get(end);

        if (held !== undefined) {
          countEnd(usage, { id: held[0], kind: held[2], out: held[1] }, -1);
          reserved.delete(end);
        }
      }
    };

    const routeOne = (hop: Hop) => {
      const from = byId.get(hop.from);
      const to = byId.get(hop.to);

      if (from === undefined || to === undefined || hop.from === hop.to) {
        return;
      }

      release(hop);

      const key = pairKey(hop.from, hop.to);
      const ends = new Set([hop.from, hop.to]);
      const override = overrides[hop.id];

      const halfUnits =
        override === undefined
          ? cappedRoute(grid, { key, usage }, { from, to })
          : Arr.map(override, toHalfUnits);

      if (halfUnits.length === 0) {
        return;
      }

      record(grid, { ends: [hop.from, hop.to], key, usage }, halfUnits);

      const points =
        override ??
        Arr.map(halfUnits, (point) => ({
          x: point.x / scale,
          y: point.y / scale,
        }));

      const { distance, length } = routeLength(points);

      routes[hop.id] = {
        crosses: crossesOf(boxes, ends, halfUnits),
        overridden: override !== undefined,
        points,
        tooLong: length > routeCap(distance),
      };
    };

    for (const hop of data.hops) {
      if (Rec.has(overrides, hop.id)) {
        routeOne(hop);
      }
    }

    const span = (hop: Hop) => {
      const from = byId.get(hop.from);
      const to = byId.get(hop.to);

      return from === undefined || to === undefined
        ? 0
        : Math.abs(from.x0 + from.x1 - to.x0 - to.x1) +
            Math.abs(from.y0 + from.y1 - to.y0 - to.y1);
    };

    const automatic = Arr.sort(
      Arr.filter(data.hops, (hop) => !Rec.has(overrides, hop.id)),
      Order.mapInput(Order.Number, (hop: Hop) => -span(hop))
    );

    for (const hop of automatic) {
      routeOne(hop);
    }

    return Rec.fromEntries(
      Arr.flatMap(data.hops, ({ id }) => {
        const route = routes[id];

        return route === undefined ? [] : [[id, route] as const];
      })
    );
  }
);

interface RevealedSource {
  readonly data: MapData;
  readonly layout: Layout;
  readonly revealed: ReadonlySet<string>;
}

/**
 * Routes the hops between revealed structures around the revealed
 * structures only, as one chapter of the walkthrough draws them. A chapter
 * that shows three structures routes them as if nothing else were there,
 * so its hops stay short; a later chapter that reveals more routes again.
 */
export const routeRevealed = ({
  data,
  layout,
  revealed,
}: RevealedSource): Readonly<Record<string, HopRoute>> =>
  routeHops(
    {
      ...data,
      hops: Arr.filter(
        data.hops,
        ({ from, to }) => revealed.has(from) && revealed.has(to)
      ),
      structures: Arr.filter(data.structures, ({ id }) => revealed.has(id)),
    },
    layout
  );
