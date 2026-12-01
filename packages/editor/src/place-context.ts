import type { GridPoint, Shape, Status } from "@axonometric/contracts";
import { createContext, use } from "react";

export interface Draft {
  readonly group: string;
  readonly name: string;
  readonly shape: Shape;
  readonly status: Status;
}

export interface Placing {
  readonly draft: Draft;
  readonly open: boolean;
  readonly pick: (picking: boolean) => void;
  readonly picking: boolean;
  readonly setDraft: (draft: Draft) => void;
  readonly setOpen: (open: boolean) => void;
  readonly setSpot: (spot: GridPoint | null) => void;
  readonly spot: GridPoint | null;
}

export const PlaceContext = createContext<Placing | null>(null);

export const usePlacing = (): Placing | null => use(PlaceContext);
