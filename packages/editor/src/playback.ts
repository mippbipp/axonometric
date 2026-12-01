import type { Hop } from "@axonometric/contracts";
import { createContext, use, useSyncExternalStore } from "react";

import type { PacketRun } from "./chapters.ts";

const reducedMotionQuery = "(prefers-reduced-motion: reduce)";

const subscribeToReducedMotion = (onChange: () => void) => {
  const query = globalThis.matchMedia(reducedMotionQuery);

  query.addEventListener("change", onChange);

  return () => {
    query.removeEventListener("change", onChange);
  };
};

const prefersReducedMotion = () =>
  globalThis.matchMedia(reducedMotionQuery).matches;

export const useReducedMotion = () =>
  useSyncExternalStore(
    subscribeToReducedMotion,
    prefersReducedMotion,
    () => false
  );

export interface SelectedPacket {
  readonly hop: Hop;
  readonly index: number;
  readonly run: PacketRun;
}

export interface Playback {
  readonly closePacket: () => void;
  readonly pause: () => void;
  readonly play: () => void;
  readonly playing: boolean;
  readonly reducedMotion: boolean;
  readonly runs: ReadonlyArray<PacketRun>;
  readonly selected: SelectedPacket | null;
  readonly selectPacket: (run: number) => void;
  readonly step: () => void;
}

export const PlaybackContext = createContext<Playback | null>(null);

export const ClockContext = createContext(0);

export const usePlayback = (): Playback => {
  const value = use(PlaybackContext);

  if (value === null) {
    throw new Error("usePlayback needs a PlaybackProvider above it.");
  }

  return value;
};

export const usePlaybackClock = () => use(ClockContext);

export const reducedMotionNote =
  "Packets stay still because your system asks for reduced motion. Step still moves them.";
