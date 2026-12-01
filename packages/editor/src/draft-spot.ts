import type { Placement } from "@axonometric/contracts";
import { createContext, use } from "react";

export interface ChosenSpot {
  readonly added: number;
  readonly spot: Placement;
}

export type DraftSpot =
  | { readonly kind: "picked"; readonly spot: Placement }
  | ({ readonly kind: "chosen" } & ChosenSpot)
  | { readonly kind: "finding"; readonly last: ChosenSpot | undefined };

export interface DraftSpotState {
  readonly checking: boolean;
  readonly spot: DraftSpot;
}

export const spotShown = (drafted: DraftSpot): Placement | undefined =>
  drafted.kind === "finding" ? drafted.last?.spot : drafted.spot;

export interface DraftOutline {
  readonly picked: boolean;
  readonly spot: Placement | undefined;
}

export const DraftSpotContext = createContext<DraftSpotState | null>(null);

export const DraftOutlineContext = createContext<DraftOutline | null>(null);

export const useDraftOutline = (): DraftOutline | null =>
  use(DraftOutlineContext);

export const useDraftSpot = (): DraftSpotState | null => use(DraftSpotContext);
