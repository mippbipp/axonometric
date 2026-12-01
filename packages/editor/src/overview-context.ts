import { createContext, use } from "react";
import type { RefObject } from "react";

export interface OverviewPageState {
  readonly buttonRef: RefObject<HTMLButtonElement | null>;
  readonly close: () => void;
  readonly open: boolean;
  readonly pageId: string;
  readonly toggle: () => void;
}

export const OverviewPageContext = createContext<OverviewPageState | null>(
  null
);

export const useOverviewPage = (): OverviewPageState => {
  const value = use(OverviewPageContext);

  if (value === null) {
    throw new Error("useOverviewPage needs an OverviewPageProvider above it.");
  }

  return value;
};
