import { createContext, use } from "react";

export type Tab = "details" | "questions" | "flows" | "pending" | "history";

export interface SideTab {
  readonly choose: (tab: Tab) => void;
  readonly chosen: Tab;
}

export const SideTabContext = createContext<SideTab | null>(null);

export const useSideTab = (): SideTab => {
  const value = use(SideTabContext);

  if (value === null) {
    throw new Error("useSideTab needs a SideTabProvider");
  }

  return value;
};
