import type { DifferenceLines, HistoryList } from "@axonometric/contracts";
import { createContext, use } from "react";

export interface HistoryPanel {
  readonly differences: DifferenceLines | null;
  readonly entries: HistoryList | null;
  readonly failure: string | null;
  readonly loading: boolean;
  readonly open: (revision: number) => void;
  readonly opened: number | null;
  readonly pendingCount: number;
}

export const HistoryContext = createContext<HistoryPanel | null>(null);

export const useHistory = (): HistoryPanel | null => use(HistoryContext);
