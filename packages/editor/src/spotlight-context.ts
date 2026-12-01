import type { Spotlight, SpotlightTarget } from "@axonometric/contracts";
import { createContext, use } from "react";

export interface SpotlightState {
  readonly hoveredHop: string | null;
  readonly play: Spotlight | null;
  readonly spotlight: Spotlight | null;
}

export interface SpotlightTargets {
  readonly hovered: SpotlightTarget | null;
  readonly pinned: SpotlightTarget | null;
}

export interface SpotlightActions {
  readonly current: () => SpotlightTargets;
  readonly hoverHop: (hop: string | null) => void;
  readonly lightUp: (spotlight: Spotlight | null) => void;
}

export const SpotlightContext = createContext<SpotlightState | null>(null);

export const DrawnSpotlightContext = createContext<Spotlight | null>(null);

export const SpotlightActionsContext = createContext<SpotlightActions | null>(
  null
);

export const useSpotlight = (): SpotlightState => {
  const value = use(SpotlightContext);

  if (value === null) {
    throw new Error("useSpotlight needs a SpotlightProvider above it.");
  }

  return value;
};

export const useSpotlightActions = (): SpotlightActions => {
  const value = use(SpotlightActionsContext);

  if (value === null) {
    throw new Error("useSpotlightActions needs a SpotlightProvider above it.");
  }

  return value;
};
