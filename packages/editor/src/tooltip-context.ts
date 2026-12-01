import type { TooltipController } from "@axonometric/ui/components/tooltip";
import { createContext, use } from "react";

export interface Hovered {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

export interface TooltipActions {
  readonly controller: TooltipController<string>;
  readonly hide: (id: string) => void;
  readonly last: () => Hovered | null;
  readonly show: (hovered: Hovered) => void;
}

export const HoveredIdContext = createContext<string | null>(null);

export const TooltipActionsContext = createContext<TooltipActions | null>(null);

export const useTooltipActions = (): TooltipActions => {
  const value = use(TooltipActionsContext);

  if (value === null) {
    throw new Error("useTooltipActions needs a TooltipProvider above it.");
  }

  return value;
};
