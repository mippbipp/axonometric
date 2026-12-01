import type { ChangeId } from "@axonometric/contracts";
import type { Array as Arr } from "effect";
import { createContext, use } from "react";

export interface Accepting {
  readonly accept: (
    ids: "all" | Arr.NonEmptyReadonlyArray<ChangeId>,
    message: string
  ) => void;
  readonly busy: boolean;
  readonly canAccept: boolean;
}

export const AcceptingContext = createContext<Accepting | null>(null);

export const useAccepting = (): Accepting | null => use(AcceptingContext);
