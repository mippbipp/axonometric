import { growRect, toPoints } from "@axonometric/contracts";
import type { ScreenPoint, ScreenRect, Shape } from "@axonometric/contracts";
import { Array as Arr } from "effect";
import type { ReactNode } from "react";

import { useDrawing } from "./drawing-context.ts";
import { LookContext, looksOf, useHatching, useLook } from "./look.ts";
import { CodeChip, OffMark } from "./shapes.tsx";
import type { StructureDrawingProps } from "./structure-drawing.ts";

const stripHeight = 7;

const iconSize = 13;

interface IconProps {
  readonly hatch: string;
}

function BoxIcon() {
  const { face } = useLook();
  const s = iconSize;

  return (
    <>
      <polygon
        data-face=""
        fill={face}
        points={toPoints([
          { sx: 0, sy: -s },
          { sx: s, sy: -s / 2 },
          { sx: s, sy: s / 2 },
          { sx: 0, sy: s },
          { sx: -s, sy: s / 2 },
          { sx: -s, sy: -s / 2 },
        ])}
      />
      <polyline
        fill="none"
        points={toPoints([
          { sx: -s, sy: -s / 2 },
          { sx: 0, sy: 0 },
          { sx: s, sy: -s / 2 },
        ])}
      />
      <line x1={0} x2={0} y1={0} y2={s} />
    </>
  );
}

function TallIcon() {
  const { face } = useLook();
  const s = iconSize;
  const floors = [-0.5, 0, 0.5];

  return (
    <>
      <rect
        data-face=""
        fill={face}
        height={s * 2.2}
        width={s * 1.2}
        x={-s * 0.6}
        y={-s * 1.1}
      />
      {Arr.map(floors, (at) => (
        <line key={at} x1={-s * 0.6} x2={s * 0.6} y1={s * at} y2={s * at} />
      ))}
    </>
  );
}

function StoreIcon() {
  const { face } = useLook();
  const rx = iconSize;
  const ry = iconSize * 0.36;
  const layer = (iconSize * 2 - ry * 2) / 3;
  const top = -iconSize + ry;

  return (
    <>
      {Arr.map([2, 1, 0], (index) => {
        const y = top + index * layer;

        return (
          <path
            d={`M${-rx},${y} L${-rx},${y + layer} A${rx},${ry} 0 0 0 ${rx},${y + layer} L${rx},${y} Z`}
            data-face=""
            fill={face}
            key={index}
          />
        );
      })}
      <ellipse cx={0} cy={top} data-face="" fill={face} rx={rx} ry={ry} />
    </>
  );
}

function CardsIcon() {
  const { face } = useLook();
  const s = iconSize;

  return (
    <>
      {Arr.map([0, 1, 2], (index) => (
        <rect
          data-face=""
          fill={face}
          height={s * 2 - 8}
          key={index}
          width={s * 2 - 8}
          x={-s + index * 4}
          y={-s + index * 4}
        />
      ))}
    </>
  );
}

function SlabIcon({ hatch }: IconProps) {
  const { face } = useLook();
  const hatching = useHatching(hatch);
  const s = iconSize;
  const top = { height: s * 0.8, width: s * 4, x: -s * 2, y: -s * 0.55 };

  return (
    <>
      <rect data-face="" {...top} fill={face} />
      {hatching === undefined ? null : <rect {...top} {...hatching} />}
      <rect
        data-face=""
        fill={face}
        height={s * 0.35}
        width={top.width}
        x={top.x}
        y={top.y + top.height}
      />
    </>
  );
}

function ScreenIcon() {
  const { face, paint } = useLook();
  const s = iconSize;

  return (
    <>
      <rect
        data-face=""
        fill={face}
        height={s * 1.7}
        width={s * 2.4}
        x={-s * 1.2}
        y={-s * 0.85}
      />
      <rect
        fill={paint.paper}
        height={s * 1.2}
        strokeWidth={0.9}
        width={s * 1.9}
        x={-s * 0.95}
        y={-s * 0.6}
      />
      {Arr.map([-0.3, 0, 0.3], (at, index) => (
        <line
          key={at}
          opacity={0.7}
          x1={-s * 0.7}
          x2={s * (index === 2 ? 0.1 : 0.7)}
          y1={s * at}
          y2={s * at}
        />
      ))}
    </>
  );
}

function GateIcon() {
  const { face, solid } = useLook();
  const s = iconSize;

  return (
    <>
      <rect
        data-face=""
        fill={face}
        height={s * 2}
        width={s * 2}
        x={-s}
        y={-s}
      />
      <rect fill={solid} height={s * 0.5} width={s * 2} x={-s} y={-s * 0.25} />
    </>
  );
}

function JobIcon() {
  const { face } = useLook();
  const s = iconSize;

  return (
    <>
      <circle data-face="" fill={face} r={s} />
      <path
        d={`M0,${-s * 0.65} L0,0 L${s * 0.5},0`}
        fill="none"
        strokeWidth={1.4}
      />
    </>
  );
}

function PersonIcon() {
  const { face } = useLook();
  const s = iconSize;

  return (
    <>
      <path
        d={`M${-s},${s} A${s},${s * 0.9} 0 0 1 ${s},${s} Z`}
        data-face=""
        fill={face}
      />
      <circle cy={-s * 0.35} data-face="" fill={face} r={s * 0.5} />
    </>
  );
}

function DocumentIcon() {
  const { face } = useLook();
  const s = iconSize;
  const fold = s * 0.6;
  const left = -s * 0.8;
  const right = s * 0.8;

  return (
    <>
      <polygon
        data-face=""
        fill={face}
        points={toPoints([
          { sx: left, sy: -s },
          { sx: right - fold, sy: -s },
          { sx: right, sy: -s + fold },
          { sx: right, sy: s },
          { sx: left, sy: s },
        ])}
      />
      <g data-fold="">
        <polygon
          data-face=""
          fill={face}
          points={toPoints([
            { sx: right - fold, sy: -s },
            { sx: right - fold, sy: -s + fold },
            { sx: right, sy: -s + fold },
          ])}
        />
      </g>
      {Arr.map([0, 0.35, 0.7], (at, index) => (
        <line
          key={at}
          opacity={0.7}
          x1={left + s * 0.3}
          x2={index === 2 ? 0 : right - s * 0.3}
          y1={s * at - s * 0.1}
          y2={s * at - s * 0.1}
        />
      ))}
    </>
  );
}

function ExternalIcon() {
  const { face } = useLook();
  const s = iconSize;

  return (
    <>
      <rect
        data-face=""
        fill={face}
        height={s * 1.6}
        strokeWidth={1}
        width={s * 1.2}
        x={-s * 0.2}
        y={-s * 0.8}
      />
      <path
        d={`M${-s},0 L${s * 0.4},0 M${s * 0.05},${-s * 0.35} L${s * 0.4},0 L${s * 0.05},${s * 0.35}`}
        fill="none"
        strokeLinecap="round"
        strokeWidth={1}
      />
    </>
  );
}

const icons = {
  box: BoxIcon,
  cards: CardsIcon,
  document: DocumentIcon,
  external: ExternalIcon,
  gate: GateIcon,
  job: JobIcon,
  person: PersonIcon,
  screen: ScreenIcon,
  slab: SlabIcon,
  store: StoreIcon,
  tall: TallIcon,
} as const satisfies Record<Shape, (props: IconProps) => ReactNode>;

const haloInset = 12;

const ringGap = 4;

function Box({
  hatch,
  rect,
}: {
  readonly hatch: string;
  readonly rect: ScreenRect;
}) {
  const { face } = useLook();
  const hatching = useHatching(hatch);
  const width = rect.right - rect.left;
  const height = rect.bottom - rect.top;

  return (
    <>
      <rect
        data-face=""
        fill={face}
        height={height}
        width={width}
        x={rect.left}
        y={rect.top}
      />
      {hatching === undefined ? null : (
        <rect
          height={stripHeight}
          width={width}
          x={rect.left}
          y={rect.bottom - stripHeight}
          {...hatching}
        />
      )}
      <line
        strokeWidth={0.9}
        x1={rect.left}
        x2={rect.right}
        y1={rect.bottom - stripHeight}
        y2={rect.bottom - stripHeight}
      />
    </>
  );
}

const offMarkAt = (rect: ScreenRect): ScreenPoint => ({
  sx: rect.right - 12,
  sy: rect.top + 12,
});

export function PlanStructure({
  faded,
  hatch,
  isNew,
  placed: { bounds, chip, structure },
}: StructureDrawingProps) {
  const { Frame, paint } = useDrawing();
  const look = looksOf(paint)[structure.status];
  const Icon = icons[structure.shape];
  const external = structure.shape === "external";
  const box = external ? growRect(bounds, -haloInset) : bounds;
  const ring = growRect(box, ringGap);

  return (
    <Frame
      faded={faded}
      id={structure.id}
      isNew={isNew}
      look={look}
      name={structure.name}
      shape={structure.shape}
      status={structure.status}
    >
      <LookContext value={look}>
        {external ? (
          <rect
            data-external-ring=""
            fill={paint.paper}
            height={ring.bottom - ring.top}
            strokeWidth={0.9}
            width={ring.right - ring.left}
            x={ring.left}
            y={ring.top}
          />
        ) : null}
        <Box hatch={hatch} rect={box} />
        {isNew ? (
          <rect
            data-new-marker={structure.id}
            fill={paint.ink}
            fillOpacity={0.15}
            height={box.bottom - box.top}
            pointerEvents="none"
            stroke="none"
            width={box.right - box.left}
            x={box.left}
            y={box.top}
          />
        ) : null}
        <g
          data-plan-icon={structure.shape}
          transform={`translate(${(box.left + box.right) / 2} ${(box.top + box.bottom - stripHeight) / 2})`}
        >
          <Icon hatch={hatch} />
        </g>
        {chip === undefined ? null : (
          <CodeChip code={structure.code} rect={chip} />
        )}
        {structure.status === "off" ? <OffMark at={offMarkAt(box)} /> : null}
      </LookContext>
    </Frame>
  );
}
