import { Array as Arr, Option, Order, Record as Rec } from "effect";

import { arrowLength, endGap, endRange, endWidths } from "./ends.ts";
import { gridOnScreen } from "./iso.ts";
import type { GridPosition } from "./iso.ts";
import { laneRoutes, laneWidths } from "./lanes.ts";
import type { Placement } from "./layout.ts";
import { planUnit } from "./plan.ts";
import type { View } from "./plan.ts";
import type { HopRoute } from "./routing.ts";

export interface DrawnHop {
  readonly from: string;
  readonly id: string;
  readonly to: string;
}

const unitOnScreen: Readonly<Record<View, number>> = {
  iso: gridOnScreen,
  plan: planUnit,
};

const headRoom = 4;

const jogStep = 8;

const nudge = 6;

const lineGap = 4;

const startJog = 0.25;

const legMargin = 0.05;

interface End {
  readonly alongX: boolean;
  readonly at: number;
  readonly beside: ReadonlyArray<number>;
  readonly crossings: ReadonlyArray<Crossing>;
  readonly edge: number;
  readonly first: boolean;
  readonly high: number;
  readonly hop: number;
  readonly inward: 1 | -1;
  readonly low: number;
  readonly room: number;
  readonly width: number;
}

interface Crossing {
  readonly depth: number;
  readonly high: number;
  readonly low: number;
}

const besideReach = 0.6;

const besideOf = ({
  leg,
  others,
}: {
  readonly leg: {
    readonly alongX: boolean;
    readonly edge: number;
    readonly inward: 1 | -1;
  };
  readonly others: ReadonlyArray<ReadonlyArray<GridPosition>>;
}) =>
  Arr.flatMap(others, (line) =>
    Arr.flatMap(line.slice(1), (end, index) => {
      const start = line[index];

      if (start === undefined) {
        return [];
      }

      const square = leg.alongX ? start.x === end.x : start.y === end.y;
      const along = leg.alongX ? start.x : start.y;
      const [one, two] = leg.alongX ? [start.y, end.y] : [start.x, end.x];

      const near = Math.min(
        (one - leg.edge) * leg.inward,
        (two - leg.edge) * leg.inward
      );

      const far = Math.max(
        (one - leg.edge) * leg.inward,
        (two - leg.edge) * leg.inward
      );

      return square && near > 0.05 && near < besideReach && far > near
        ? [along]
        : [];
    })
  );

const crossingsOf = ({
  leg,
  others,
}: {
  readonly leg: {
    readonly alongX: boolean;
    readonly at: number;
    readonly edge: number;
    readonly inward: 1 | -1;
  };
  readonly others: ReadonlyArray<ReadonlyArray<GridPosition>>;
}) =>
  Arr.flatMap(others, (line) =>
    Arr.flatMap(line.slice(1), (end, index) => {
      const start = line[index];

      if (start === undefined) {
        return [];
      }

      const [across, from, to] = leg.alongX
        ? [start.y, start.x, end.x]
        : [start.x, start.y, end.y];

      const flat = leg.alongX ? start.y === end.y : start.x === end.x;
      const depth = (across - leg.edge) * leg.inward;

      return flat && depth > 0
        ? [{ depth, high: Math.max(from, to), low: Math.min(from, to) }]
        : [];
    })
  );

const endOf = ({
  first,
  hop,
  line,
  others,
  placement,
  view,
}: {
  readonly first: boolean;
  readonly hop: number;
  readonly line: ReadonlyArray<GridPosition>;
  readonly others: ReadonlyArray<ReadonlyArray<GridPosition>>;
  readonly placement: Placement | undefined;
  readonly view: View;
}): End | undefined => {
  const point = first ? line[0] : line.at(-1);
  const next = first ? line[1] : line.at(-2);

  if (point === undefined || next === undefined || placement === undefined) {
    return undefined;
  }

  const alongX = point.x === next.x;
  const at = alongX ? point.x : point.y;
  const edge = alongX ? point.y : point.x;
  const origin = alongX ? placement.x : placement.y;
  const length = alongX ? placement.w : placement.d;
  const across = alongX ? next.y - point.y : next.x - point.x;
  const near = alongX ? placement.y : placement.x;
  const far = near + (alongX ? placement.d : placement.w);

  if (point.x !== next.x && point.y !== next.y) {
    return undefined;
  }

  if (Math.abs(edge - near) > 1e-9 && Math.abs(edge - far) > 1e-9) {
    return undefined;
  }

  const { high, low } = endRange(length);
  const widths = endWidths[view];
  const share = line.length === 2 ? 2 : 1;

  const inward = across < 0 ? -1 : 1;

  return {
    alongX,
    at,
    beside: besideOf({ leg: { alongX, edge, inward }, others }),
    crossings: crossingsOf({ leg: { alongX, at, edge, inward }, others }),
    edge,
    first,
    high: origin + high,
    hop,
    inward,
    low: origin + low,
    room: Math.max(0, Math.abs(across) - legMargin) / share,
    width: first ? widths.start : widths.head,
  };
};

const offsetsOf = (members: ReadonlyArray<End>) =>
  Arr.reduce(members, Arr.empty<number>(), (done, member, index) => {
    const before = members[index - 1];
    const last = done.at(-1);

    return before === undefined || last === undefined
      ? [0]
      : [...done, last + endGap(before.width, member.width)];
  });

interface Cluster {
  readonly members: ReadonlyArray<End>;
  readonly targets: ReadonlyArray<number>;
}

const clusterOf = (members: ReadonlyArray<End>): Cluster => {
  const offsets = offsetsOf(members);
  const [first] = members;
  const span = offsets.at(-1) ?? 0;

  if (first === undefined) {
    return { members, targets: [] };
  }

  const mean =
    Arr.reduce(
      members,
      0,
      (sum, end, index) => sum + end.at - (offsets[index] ?? 0)
    ) / members.length;

  const start = Math.max(first.low, Math.min(mean, first.high - span));

  return { members, targets: Arr.map(offsets, (offset) => start + offset) };
};

const crowds = (a: Cluster, b: Cluster) => {
  const end = a.targets.at(-1);
  const [start] = b.targets;
  const left = a.members.at(-1);
  const [right] = b.members;

  return (
    end !== undefined &&
    start !== undefined &&
    left !== undefined &&
    right !== undefined &&
    start - end < endGap(left.width, right.width) - 1e-9
  );
};

const spread = (ends: ReadonlyArray<End>): ReadonlyArray<number> => {
  let clusters = Arr.map(ends, (end) => clusterOf([end]));

  const findCrowded = () =>
    Arr.findFirstIndex(clusters, (cluster, at) => {
      const next = clusters[at + 1];

      return next !== undefined && crowds(cluster, next);
    });

  let crowded = findCrowded();

  while (Option.isSome(crowded)) {
    const at = crowded.value;
    const a = clusters[at];
    const b = clusters[at + 1];

    clusters = [
      ...clusters.slice(0, at),
      clusterOf([...(a?.members ?? []), ...(b?.members ?? [])]),
      ...clusters.slice(at + 2),
    ];

    crowded = findCrowded();
  }

  return Arr.flatMap(clusters, ({ targets }) => targets);
};

const clearOfLines = (
  ends: ReadonlyArray<End>,
  targets: ReadonlyArray<number>
): ReadonlyArray<number> =>
  Arr.reduce(ends, Arr.empty<number>(), (done, end, index) => {
    const target = targets[index] ?? end.at;
    const unit = unitOnScreen.iso;
    const gap = lineGap / unit;

    const hit = Arr.findFirst(
      end.beside,
      (line) => Math.abs(target - line) < gap
    );

    const before = done.at(-1);
    const next = targets[index + 1];
    const previous = ends[index - 1];
    const following = ends[index + 1];

    return [
      ...done,
      Option.match(hit, {
        onNone: () => target,
        onSome: (line) => {
          const after = line + gap;
          const under = line - gap;

          const roomAfter =
            after <= end.high &&
            (next === undefined ||
              following === undefined ||
              next - after >= endGap(end.width, following.width) - 1e-9);

          const roomUnder =
            under >= end.low &&
            (before === undefined ||
              previous === undefined ||
              under - before >= endGap(previous.width, end.width) - 1e-9);

          if (roomAfter && (!roomUnder || after - target <= target - under)) {
            return after;
          }

          return roomUnder ? under : target;
        },
      }),
    ];
  });

interface Fan {
  readonly end: End;
  readonly jog: number;
  readonly target: number;
}

const fanned = (
  row: ReadonlyArray<{ readonly end: End; readonly target: number }>,
  { view }: { readonly view: View }
): ReadonlyArray<Fan> => {
  const unit = unitOnScreen[view];
  const clear = (arrowLength + headRoom) / unit;
  const step = jogStep / unit;
  const near = lineGap / unit;

  const settled = Arr.map(row, ({ end, target }, index) => {
    const headsAway = Arr.every(
      row,
      (other, at) =>
        at === index ||
        Math.abs(other.target - end.at) >=
          endGap(end.width, other.end.width) - 1e-9
    );

    return end.first && Math.abs(target - end.at) < nudge / unit && headsAway
      ? { end, target: end.at }
      : { end, target };
  });

  const jogs = Arr.map(settled, ({ end, target }) =>
    target === end.at ? 0 : end.first ? startJog : clear
  );

  const toward = (i: number, j: number) => {
    const mine = settled[i];
    const theirs = settled[j];

    if (mine === undefined || theirs === undefined) {
      return false;
    }

    const move = mine.target - mine.end.at;
    const way = Math.sign(theirs.end.at - mine.end.at);

    return (
      move !== 0 &&
      Math.sign(move) === way &&
      (way > 0
        ? mine.target > theirs.end.at - near
        : mine.target < theirs.end.at + near)
    );
  };

  const outwards = (jog: number, { end, target }: (typeof settled)[number]) =>
    Arr.reduce(
      Arr.sort(
        Arr.filter(
          end.crossings,
          ({ high, low }) =>
            Math.max(low, Math.min(end.at, target) - near) <=
            Math.min(high, Math.max(end.at, target) + near)
        ),
        Order.mapInput(Order.Number, ({ depth }: Crossing) => depth)
      ),
      jog,
      (depth, cross) =>
        Math.abs(depth - cross.depth) < near ? cross.depth + near : depth
    );

  Arr.forEach(settled, () => {
    Arr.forEach(settled, (_, i) => {
      Arr.forEach(settled, (__, j) => {
        if (i !== j && toward(i, j)) {
          jogs[j] = Math.max(jogs[j] ?? 0, (jogs[i] ?? 0) + step);
        }
      });
    });

    Arr.forEach(settled, (item, index) => {
      const jog = jogs[index] ?? 0;

      jogs[index] = jog === 0 ? 0 : outwards(jog, item);
    });
  });

  return Arr.map(settled, ({ end, target }, index) => ({
    end,
    jog: Math.min(jogs[index] ?? 0, end.room),
    target,
  }));
};

const pointsOf = ({ end, jog, target }: Fan): ReadonlyArray<GridPosition> => {
  const at = (along: number, depth: number): GridPosition =>
    end.alongX
      ? { x: along, y: end.edge + end.inward * depth }
      : { x: end.edge + end.inward * depth, y: along };

  return target === end.at
    ? [at(end.at, 0)]
    : [at(target, 0), at(target, jog), at(end.at, jog)];
};

/**
 * Each hop's line as a view draws it, on the ground in grid units: its own
 * lane (see `laneRoutes`), with the ends on each structure's edge spread
 * apart so arrowheads and line starts keep clear of each other, and a
 * right-angled jog from the lane to the end just before the edge. A route
 * override is drawn as it is.
 */
export const drawnRoutes = ({
  hops,
  placements,
  routes,
  view,
}: {
  readonly hops: ReadonlyArray<DrawnHop>;
  readonly placements: Readonly<Record<string, Placement>>;
  readonly routes: Readonly<Record<string, HopRoute>>;
  readonly view: View;
}): Readonly<Record<string, ReadonlyArray<GridPosition>>> => {
  const lanes = laneRoutes(routes, laneWidths[view]);
  const listed = Arr.filter(hops, ({ id }) => lanes[id] !== undefined);

  const ends = Arr.flatMap(listed, (hop, index) => {
    const line = lanes[hop.id] ?? [];

    if (routes[hop.id]?.overridden !== false) {
      return [];
    }

    return Arr.flatMap(
      [
        { first: true, id: hop.from },
        { first: false, id: hop.to },
      ],
      ({ first, id }) => {
        const end = endOf({
          first,
          hop: index,
          line,
          others: Arr.filter(
            Arr.map(listed, ({ id: other }) => lanes[other] ?? []),
            (_, at) => at !== index
          ),
          placement: placements[id],
          view,
        });

        return end === undefined ? [] : [{ end, id }];
      }
    );
  });

  const groups = Arr.groupBy(
    ends,
    ({ end, id }) => `${id}|${end.alongX}|${end.edge}`
  );

  const fans = Arr.flatMap(Rec.values(groups), (group) => {
    const sorted = Arr.sort(
      Arr.map(group, ({ end }) => end),
      Order.mapInput(Order.Number, ({ at }: End) => at)
    );

    const targets = clearOfLines(sorted, spread(sorted));

    return fanned(
      Arr.map(sorted, (end, at) => ({ end, target: targets[at] ?? end.at })),
      { view }
    );
  });

  return Rec.fromEntries(
    Arr.map(listed, (hop, index) => {
      const line = lanes[hop.id] ?? [];
      const mine = Arr.filter(fans, ({ end }) => end.hop === index);
      const start = Arr.findFirst(mine, ({ end }) => end.first);
      const tail = Arr.findFirst(mine, ({ end }) => !end.first);

      const front = Option.match(start, {
        onNone: () => line.slice(0, 1),
        onSome: pointsOf,
      });

      const back = Option.match(tail, {
        onNone: () => line.slice(-1),
        onSome: (fan) => Arr.reverse(pointsOf(fan)),
      });

      return [hop.id, [...front, ...line.slice(1, -1), ...back]] as const;
    })
  );
};
