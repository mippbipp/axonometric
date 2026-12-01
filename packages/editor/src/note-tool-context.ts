import type { GridPoint } from "@axonometric/contracts";
import { createContext, use } from "react";

export interface NoteTool {
  readonly arm: (armed: boolean) => void;
  readonly armed: boolean;
  readonly cursor: GridPoint | null;
  readonly pick: (spot: GridPoint | null) => void;
  readonly spot: GridPoint | null;
}

export const NoteToolContext = createContext<NoteTool | null>(null);

export const useNoteTool = (): NoteTool | null => use(NoteToolContext);
