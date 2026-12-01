// oxlint-disable effecttsgo/missing-pipeable-signature -- called with its arguments in hand, never piped.
import { groundOutline, groundProjections } from "@axonometric/contracts";
import type {
  GridPoint,
  NoteBearers,
  Placement,
  Scene,
  ScreenPoint,
} from "@axonometric/contracts";

import { spotRingCorners } from "./note-bearers.ts";

export interface FitExtras {
  readonly candidate: Placement | null;
  readonly notes: {
    readonly hops: ReadonlyArray<string>;
    readonly spots: ReadonlyArray<GridPoint>;
    readonly structures: ReadonlyArray<string>;
  } | null;
}

export const noFitExtras: FitExtras = { candidate: null, notes: null };

export const fitExtrasOf = (
  bearers: NoteBearers | null,
  candidate: Placement | undefined
): FitExtras => ({
  candidate: candidate ?? null,
  notes:
    bearers === null
      ? null
      : {
          hops: [...bearers.hops],
          spots: bearers.spots,
          structures: [...bearers.structures],
        },
});

const bearersOf = new WeakMap<FitExtras, NoteBearers | null>();

const bearersFor = (extras: FitExtras): NoteBearers | null => {
  const known = bearersOf.get(extras);

  if (known !== undefined) {
    return known;
  }

  const made =
    extras.notes === null
      ? null
      : {
          hops: new Set(extras.notes.hops),
          spots: extras.notes.spots,
          structures: new Set(extras.notes.structures),
        };

  bearersOf.set(extras, made);

  return made;
};

export const fitExtraPoints = (
  scene: Scene,
  extras: FitExtras
): ReadonlyArray<ScreenPoint> => [
  ...spotRingCorners(scene, bearersFor(extras)),
  ...(extras.candidate === null
    ? []
    : groundOutline(extras.candidate, groundProjections[scene.view])),
];
