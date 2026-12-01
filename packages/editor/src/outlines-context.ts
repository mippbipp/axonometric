import type { Placement } from "@axonometric/contracts";
import { createContext, use } from "react";

export interface DropOutlines {
  readonly moving: ReadonlyArray<{
    readonly from: Placement;
    readonly id: string;
    readonly to: Placement;
  }>;
  readonly refusal: string | undefined;
}

export interface DropOutlinesState {
  readonly outlines: DropOutlines | undefined;
  readonly set: (outlines: DropOutlines | undefined) => void;
}

export const DropOutlinesContext = createContext<DropOutlinesState | null>(
  null
);

export const useDropOutlines = (): DropOutlinesState | null =>
  use(DropOutlinesContext);
