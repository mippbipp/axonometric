import type { ChapterStop, FlowChoice, MapState } from "@axonometric/contracts";
import { createContext, use } from "react";

import type { PacketRun } from "./chapters.ts";

export interface Walkthrough {
  readonly back: () => void;
  readonly chooseFlow: (choice: FlowChoice) => void;
  readonly fit: ReadonlySet<string>;
  readonly flowChoice: FlowChoice;
  readonly goTo: (index: number) => void;
  readonly index: number;
  readonly isLast: boolean;
  readonly newlyRevealed: ReadonlySet<string>;
  readonly next: () => void;
  readonly playKey: string;
  readonly revealed: ReadonlySet<string>;
  readonly runs: ReadonlyArray<PacketRun>;
  readonly state: MapState;
  readonly stop: ChapterStop;
  readonly stops: ReadonlyArray<ChapterStop>;
}

export const WalkthroughContext = createContext<Walkthrough | null>(null);

export const useWalkthrough = (): Walkthrough => {
  const value = use(WalkthroughContext);

  if (value === null) {
    throw new Error("useWalkthrough needs a WalkthroughProvider above it.");
  }

  return value;
};
