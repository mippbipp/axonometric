import type { GridPoint, ScreenPoint } from "@axonometric/contracts";
import { createContext, use } from "react";

export const drawHopKey = "h";

export interface HopDraft {
  readonly from: string;
  readonly to: string | null;
}

export interface HopStretch {
  readonly end: GridPoint;
  readonly from: string;
  readonly over: string | null;
  readonly start: ScreenPoint;
}

export interface HopDrafting {
  readonly begin: (from: string, to?: string) => void;
  readonly cancel: () => void;
  readonly draft: HopDraft | null;
  readonly pick: (to: string | null) => void;
  readonly stretch: HopStretch | null;
  readonly stretchTo: (stretch: HopStretch | null) => void;
}

export const HopDraftContext = createContext<HopDrafting | null>(null);

export const useHopDraft = (): HopDrafting | null => use(HopDraftContext);
