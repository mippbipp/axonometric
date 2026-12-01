import type {
  ChangeId,
  DraggedProblem,
  FlowChange,
  HopChange,
  ProposedMap,
} from "@axonometric/contracts";
import { createContext, use } from "react";

import { useWhileEditOn } from "./edit-context.ts";
import type { ReviewDone } from "./served-store.ts";

export interface Connections {
  readonly canPropose: boolean;
  readonly discard: (id: ChangeId, done: ReviewDone<ChangeId>) => void;
  readonly problemsOfHop: (change: HopChange) => ReadonlyArray<DraggedProblem>;
  readonly proposed: ProposedMap;
  readonly proposeFlow: (
    change: FlowChange,
    done: ReviewDone<ChangeId>
  ) => void;
  readonly proposeHop: (change: HopChange, done: ReviewDone<ChangeId>) => void;
  readonly refusalOfFlow: (change: FlowChange) => string | undefined;
  readonly refusalOfHop: (change: HopChange) => string | undefined;
}

export const ConnectionsContext = createContext<Connections | null>(null);

export const useConnections = (): Connections | null =>
  useWhileEditOn(use(ConnectionsContext));

export const useProposedHopsIgnoringEdit = (): ProposedMap | undefined =>
  use(ConnectionsContext)?.proposed;
