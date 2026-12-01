import { Array as Arr, String as Str } from "effect";

export const drawingReport = `(() => {
  const toScreen = (element, points) => {
    const matrix = element.getScreenCTM();

    return points.map((point) => {
      const at = new DOMPoint(point.x, point.y).matrixTransform(matrix);

      return { x: at.x, y: at.y };
    });
  };

  const rectPolygon = (rect) => [
    { x: rect.left, y: rect.top },
    { x: rect.right, y: rect.top },
    { x: rect.right, y: rect.bottom },
    { x: rect.left, y: rect.bottom },
  ];

  const ownBox = (element) => {
    const box = element.getBBox();

    return toScreen(element, [
      { x: box.x, y: box.y },
      { x: box.x + box.width, y: box.y },
      { x: box.x + box.width, y: box.y + box.height },
      { x: box.x, y: box.y + box.height },
    ]);
  };

  const hull = (points) => {
    const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
    const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const half = (list) => {
      const out = [];

      for (const point of list) {
        while (out.length >= 2 && cross(out.at(-2), out.at(-1), point) <= 0) {
          out.pop();
        }

        out.push(point);
      }

      out.pop();

      return out;
    };

    return [...half(sorted), ...half([...sorted].reverse())];
  };

  const text = [
    ...[...document.querySelectorAll("[data-name-tag]")].map((tag) => ({
      id: "tag:" + tag.dataset.nameTag,
      polygon: rectPolygon(tag.querySelector("rect").getBoundingClientRect()),
    })),
    ...[...document.querySelectorAll("[data-hop-label]")]
      .filter((label) => getComputedStyle(label).visibility !== "hidden")
      .map((label) => ({
      id: "label:" + label.dataset.hopLabel,
      polygon: rectPolygon(label.getBoundingClientRect()),
    })),
    ...[...document.querySelectorAll("[data-zone-title]")].map((title) => ({
      id: "title:" + title.closest("[data-zone]").dataset.zone,
      polygon: ownBox(title),
    })),
  ];

  const strikes = [...document.querySelectorAll("[data-strike]")].map((line) => ({
    id: "strike:" + line.closest("[data-removed-mark]").dataset.removedMark,
    segment: toScreen(line, [
      { x: line.x1.baseVal.value, y: line.y1.baseVal.value },
      { x: line.x2.baseVal.value, y: line.y2.baseVal.value },
    ]),
  }));

  const chips = [...document.querySelectorAll("[data-code-chip]")].map((chip) => ({
    id: "chip:" + chip.closest("[data-structure]").dataset.structure,
    polygon: rectPolygon(chip.getBoundingClientRect()),
  }));

  const structures = [...document.querySelectorAll("[data-structure]")].map(
    (structure) => ({
      id: "box:" + structure.dataset.structure,
      polygon: hull(
        [...structure.querySelectorAll("polygon, rect")]
          .filter((part) => part.getBoundingClientRect().width > 0)
          .flatMap((part) =>
          part.tagName === "rect" ? ownBox(part) : toScreen(part, [...part.points])
        )
      ),
    })
  );

  const rings = [
    ...document.querySelectorAll("[data-outline] polyline, [data-pending-zone] polyline"),
  ].map((line) => {
    const [a, b] = [...line.points];

    return {
      id:
        "ring:" +
        (line.closest("[data-outline]")?.dataset.outline ?? "?"),
      segment: toScreen(line, [
        { x: a.x, y: a.y },
        { x: b.x, y: b.y },
      ]),
    };
  });

  return { text, chips, strikes, rings, structures };
})()`;

export const firstLegsReport = `(() => {
  const state = JSON.parse(
    document.getElementById("axonometric-map-state").textContent
  );
  const sourceOf = new Map(state.data.hops.map((hop) => [hop.id, hop.from]));
  const matrix = document.querySelector("[data-viewport]").getScreenCTM();

  return [...document.querySelectorAll("[data-hop]")].map((hop) => ({
    hop: hop.dataset.hop,
    from: sourceOf.get(hop.dataset.hop),
    leg: hop.dataset.route.split(" ").slice(0, 2).map((pair) => {
      const [x, y] = pair.split(",").map(Number);
      const at = new DOMPoint(x, y).matrixTransform(matrix);

      return { x: at.x, y: at.y };
    }),
  }));
})()`;

interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Drawn {
  readonly id: string;
  readonly polygon: ReadonlyArray<Point>;
}

export interface DrawnSegment {
  readonly id: string;
  readonly segment: ReadonlyArray<Point>;
}

export interface DrawingReport {
  readonly chips: ReadonlyArray<Drawn>;
  readonly rings: ReadonlyArray<DrawnSegment>;
  readonly strikes: ReadonlyArray<DrawnSegment>;
  readonly structures: ReadonlyArray<Drawn>;
  readonly text: ReadonlyArray<Drawn>;
}

export interface FirstLeg {
  readonly from: string;
  readonly hop: string;
  readonly leg: ReadonlyArray<Point>;
}

const extentAlong = (points: ReadonlyArray<Point>, axis: Point) => {
  const along = Arr.map(points, ({ x, y }) => x * axis.x + y * axis.y);

  return { max: Math.max(...along), min: Math.min(...along) };
};

const edgeNormals = (points: ReadonlyArray<Point>): ReadonlyArray<Point> =>
  Arr.map(points, (point, index) => {
    const next = points[(index + 1) % points.length] ?? point;

    return { x: next.y - point.y, y: point.x - next.x };
  });

const shareArea = (a: ReadonlyArray<Point>, b: ReadonlyArray<Point>) =>
  a.length > 0 &&
  b.length > 0 &&
  Arr.every([...edgeNormals(a), ...edgeNormals(b)], (axis) => {
    const first = extentAlong(a, axis);
    const second = extentAlong(b, axis);

    return first.min < second.max && second.min < first.max;
  });

const shrink = (polygon: ReadonlyArray<Point>): ReadonlyArray<Point> => {
  const count = Math.max(polygon.length, 1);
  const cx = Arr.reduce(polygon, 0, (sum, { x }) => sum + x) / count;
  const cy = Arr.reduce(polygon, 0, (sum, { y }) => sum + y) / count;

  return Arr.map(polygon, ({ x, y }) => {
    const length = Math.hypot(x - cx, y - cy) || 1;

    return {
      x: x - ((x - cx) / length) * 0.5,
      y: y - ((y - cy) / length) * 0.5,
    };
  });
};

export const overlap = (a: ReadonlyArray<Point>, b: ReadonlyArray<Point>) =>
  shareArea(shrink(a), shrink(b));

const lengthInside = (
  start: Point,
  end: Point,
  polygon: ReadonlyArray<Point>
) => {
  const count = Math.max(polygon.length, 1);

  const centre = {
    x: Arr.reduce(polygon, 0, (sum, { x }) => sum + x) / count,
    y: Arr.reduce(polygon, 0, (sum, { y }) => sum + y) / count,
  };

  let from = 0;
  let to = 1;

  for (const [index, corner] of polygon.entries()) {
    const next = polygon[(index + 1) % polygon.length] ?? corner;

    const inside = ({ x, y }: Point) => {
      const side =
        (next.x - corner.x) * (y - corner.y) -
        (next.y - corner.y) * (x - corner.x);

      const centreSide =
        (next.x - corner.x) * (centre.y - corner.y) -
        (next.y - corner.y) * (centre.x - corner.x);

      return centreSide < 0 ? -side : side;
    };

    const atStart = inside(start);
    const atEnd = inside(end);

    if (atStart <= 0 && atEnd <= 0) {
      return 0;
    }

    if (atStart < 0) {
      from = Math.max(from, atStart / (atStart - atEnd));
    } else if (atEnd < 0) {
      to = Math.min(to, atStart / (atStart - atEnd));
    }
  }

  return Math.max(to - from, 0) * Math.hypot(end.x - start.x, end.y - start.y);
};

export const crosses = (
  segment: ReadonlyArray<Point>,
  polygon: ReadonlyArray<Point>
) => {
  const [start, end] = segment;

  return (
    start !== undefined &&
    end !== undefined &&
    lengthInside(start, end, shrink(polygon)) > 0.5
  );
};

export const textClashes = (report: DrawingReport): ReadonlyArray<string> => [
  ...Arr.flatMap(report.text, (first, index) =>
    Arr.flatMap(Arr.drop(report.text, index + 1), (second) =>
      overlap(first.polygon, second.polygon)
        ? [`${first.id} × ${second.id}`]
        : []
    )
  ),
  ...Arr.flatMap(report.text, (text) =>
    Arr.flatMap(report.structures, (box) =>
      overlap(text.polygon, box.polygon) ? [`${text.id} × ${box.id}`] : []
    )
  ),
];

export const nameTagClashes = (
  report: DrawingReport
): ReadonlyArray<string> => {
  const tags = Arr.filter(report.text, ({ id }) => Str.startsWith("tag:")(id));

  const withText = Arr.flatMap(tags, (tag) =>
    Arr.flatMap(
      Arr.filter(report.text, ({ id }) => id !== tag.id),
      (other: Drawn) =>
        overlap(tag.polygon, other.polygon) ? [`${tag.id} × ${other.id}`] : []
    )
  );

  const withBoxes = Arr.flatMap(tags, (tag) =>
    Arr.flatMap(
      Arr.filter(
        report.structures,
        ({ id }) => id !== `box:${Str.slice(4)(tag.id)}`
      ),
      (box: Drawn) =>
        overlap(tag.polygon, box.polygon) ? [`${tag.id} × ${box.id}`] : []
    )
  );

  return Arr.dedupe([...withText, ...withBoxes]);
};
