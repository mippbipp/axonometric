// oxlint-disable effecttsgo/missing-pipeable-signature -- these are called with their arguments in hand from components, never piped.

import {
  groundProjections,
  noteMarkerRadius,
  noteMarkerStroke,
  placeNoteMarkers,
} from "@axonometric/contracts";
import type {
  GridPoint,
  NoteBearers,
  PlacedMarkers,
  Scene,
  ScreenPoint,
} from "@axonometric/contracts";
import { Array as Arr } from "effect";
import { useMemo } from "react";

import { entriesOfKind, useReview } from "./review-context.ts";

export const useNoteBearers = (): NoteBearers | null => {
  const entries = useReview()?.entries;

  return useMemo((): NoteBearers | null => {
    if (entries === undefined) {
      return null;
    }

    const targets = Arr.map(
      entriesOfKind(entries, "note"),
      ({ item }) => item.target
    );

    const spots: Array<GridPoint> = [];

    for (const target of targets) {
      if (
        target.kind === "spot" &&
        !Arr.some(spots, ({ x, y }) => x === target.x && y === target.y)
      ) {
        spots.push({ x: target.x, y: target.y });
      }
    }

    return {
      hops: new Set(
        Arr.flatMap(targets, (target) =>
          target.kind === "hop" ? [target.id] : []
        )
      ),
      spots,
      structures: new Set(
        Arr.flatMap(targets, (target) =>
          target.kind === "structure" ? [target.id] : []
        )
      ),
    };
  }, [entries]);
};

const placements = new WeakMap<Scene, WeakMap<NoteBearers, PlacedMarkers>>();

export const placedMarkers = (
  scene: Scene,
  bearers: NoteBearers
): PlacedMarkers => {
  const forScene = placements.get(scene) ?? new WeakMap();
  const cached = forScene.get(bearers);

  if (cached !== undefined) {
    return cached;
  }

  const made = placeNoteMarkers(scene, {
    ...bearers,
    ground: groundProjections[scene.view],
  });

  forScene.set(bearers, made);
  placements.set(scene, forScene);

  return made;
};

const reach = noteMarkerRadius + noteMarkerStroke / 2;

export const spotRingCorners = (
  scene: Scene,
  bearers: NoteBearers | null
): ReadonlyArray<ScreenPoint> =>
  bearers === null || bearers.spots.length === 0
    ? []
    : Arr.flatMap(
        placedMarkers(scene, bearers).spots,
        ({ marker: { sx, sy } }): ReadonlyArray<ScreenPoint> => [
          { sx: sx - reach, sy: sy - reach },
          { sx: sx + reach, sy: sy + reach },
        ]
      );
