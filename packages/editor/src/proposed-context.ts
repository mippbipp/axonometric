import type {
  BatchItem,
  ChangeId,
  Checkable,
  CheckScope,
  DraggedProblem,
  GridPoint,
  Placement,
  ProposedMap,
  StructureChange,
  StructureProposal,
} from "@axonometric/contracts";
import { createContext, use } from "react";

import { useWhileEditOn } from "./edit-context.ts";
import type { ReviewDone } from "./served-store.ts";

export interface ProposedStructures {
  readonly canPropose: boolean;
  readonly discard: (id: ChangeId, done: ReviewDone<ChangeId>) => void;
  readonly isOpenAdd: (id: string) => boolean;
  readonly nameOf: (id: string) => string;
  readonly nudge: (
    id: string,
    delta: GridPoint,
    done: ReviewDone<ChangeId>
  ) => string | undefined;
  readonly open: ReadonlyArray<StructureProposal>;
  readonly place: (
    id: string,
    next: Placement,
    done: ReviewDone<ChangeId>
  ) => string | undefined;
  readonly problemsOf: (
    items: ReadonlyArray<BatchItem>,
    options?: {
      readonly moved?: Readonly<Record<string, Placement>>;
      readonly scope?: CheckScope;
    }
  ) => ReadonlyArray<DraggedProblem>;
  readonly propose: (
    change: StructureChange,
    done: ReviewDone<ChangeId>
  ) => void;
  readonly proposed: ProposedMap;
  readonly refusalOf: (change: StructureChange) => string | undefined;
  readonly refusalOfPlace: (id: string, next: Placement) => string | undefined;
  readonly shown: Checkable;
}

export const ProposedContext = createContext<ProposedStructures | null>(null);

export const useProposed = (): ProposedStructures | null =>
  useWhileEditOn(use(ProposedContext));

export const useProposedMapIgnoringEdit = (): ProposedMap | undefined =>
  use(ProposedContext)?.proposed;
