import type { HopMark, StructureMark } from "@axonometric/contracts";

export type CompareKind = StructureMark | HopMark | "origin";

export interface Look {
  readonly dash: string | undefined;
  readonly label: string;
  readonly spoken: string;
  readonly stroke: string;
}

export const looks = {
  added: {
    dash: "10 2 2 2",
    label: "Only in this revision",
    spoken: "only in this revision",
    stroke: "stroke-added",
  },
  changed: {
    dash: undefined,
    label: "Text changed",
    spoken: "text changed",
    stroke: "stroke-changed",
  },
  moved: {
    dash: "7 3",
    label: "Moved",
    spoken: "moved",
    stroke: "stroke-moved",
  },
  origin: {
    dash: "1 4",
    label: "Where it is in the accepted map",
    spoken: "its place in the accepted map",
    stroke: "stroke-ink",
  },
  removed: {
    dash: "4 4",
    label: "Only in the accepted map (ghost)",
    spoken: "only in the accepted map",
    stroke: "stroke-removed",
  },
  resized: {
    dash: "2 2",
    label: "Resized",
    spoken: "resized",
    stroke: "stroke-resized",
  },
} as const satisfies Readonly<Record<CompareKind, Look>>;

export const legendOrder: ReadonlyArray<CompareKind> = [
  "moved",
  "resized",
  "changed",
  "added",
  "removed",
  "origin",
];
