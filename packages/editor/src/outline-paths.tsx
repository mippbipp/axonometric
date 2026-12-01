import { clearOfText, toPoints } from "@axonometric/contracts";
import type { ScreenPoint, ScreenRect } from "@axonometric/contracts";
import { Array as Arr } from "effect";

export function OutlineLines({
  className,
  closed,
  dash,
  id,
  mark,
  points,
  text,
  width,
}: {
  readonly className: string;
  readonly closed: boolean;
  readonly dash: string | undefined;
  readonly id: string;
  readonly mark: Readonly<Record<string, string>>;
  readonly points: ReadonlyArray<ScreenPoint>;
  readonly text: ReadonlyArray<ScreenRect>;
  readonly width: number;
}) {
  const pieces = clearOfText({ closed, points, text });

  return (
    <g data-outline={id} {...mark}>
      {Arr.map(pieces, ({ end, start }) => (
        <polyline
          className={className}
          fill="none"
          key={toPoints([start, end])}
          points={toPoints([start, end])}
          strokeDasharray={dash}
          strokeLinecap="butt"
          strokeWidth={width}
        />
      ))}
    </g>
  );
}
