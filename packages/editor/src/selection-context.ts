import { createContext, use } from "react";

export interface Selection {
  readonly clearMultiSelection: () => void;
  readonly comeOut: () => void;
  readonly goInside: (id: string) => void;
  readonly inside: string | null;
  readonly multiSelection: ReadonlySet<string>;
  readonly select: (id: string | null) => void;
  readonly selected: string | null;
  readonly selectedGroup: string | null;
  readonly selectedHop: string | null;
  readonly selectGroup: (id: string | null) => void;
  readonly selectHop: (id: string | null) => void;
  readonly setMultiSelection: (ids: ReadonlyArray<string>) => void;
}

export const SelectionContext = createContext<Selection | null>(null);

export const useSelection = (): Selection => {
  const value = use(SelectionContext);

  if (value === null) {
    throw new Error("useSelection needs a SelectionProvider above it.");
  }

  return value;
};
