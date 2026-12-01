import { hopsOf, structuresOf } from "@axonometric/contracts";
import type {
  Arrangement,
  ChangeId,
  GridPoint,
  Layout,
  LayoutChange,
  Placement,
  StructureMove,
} from "@axonometric/contracts";
import { Array as Arr } from "effect";
import { createContext, use } from "react";

import { useWhileEditOn } from "./edit-context.ts";

export interface Editing {
  readonly accepted: Layout;
  readonly arrange: (plan: Arrangement) => string | undefined;
  readonly canEdit: boolean;
  readonly canRedo: boolean;
  readonly canUndo: boolean;
  readonly discard: (
    ids: Arr.NonEmptyReadonlyArray<ChangeId>
  ) => string | undefined;
  readonly frozen: ReadonlyArray<LayoutChange>;
  readonly pending: ReadonlyArray<LayoutChange>;
  readonly place: (id: string, next: Placement) => string | undefined;
  readonly redo: () => void;
  readonly refusalOf: (id: string, next: Placement) => string | undefined;
  readonly refusalOfMoves: (
    moves: ReadonlyArray<StructureMove>
  ) => string | undefined;
  readonly refusalOfReroute: (
    hop: string,
    points: ReadonlyArray<GridPoint> | null
  ) => string | undefined;
  readonly reroute: (
    hop: string,
    points: ReadonlyArray<GridPoint> | null
  ) => string | undefined;
  readonly undo: () => void;
}

export const EditingContext = createContext<Editing | null>(null);

export const useEditing = (): Editing | null =>
  useWhileEditOn(use(EditingContext));

export const useEditingIgnoringEdit = (): Editing | null => use(EditingContext);

export const pendingStructures = (
  editing: Editing | null
): ReadonlySet<string> =>
  new Set(
    Arr.flatMap(
      [...(editing?.frozen ?? []), ...(editing?.pending ?? [])],
      structuresOf
    )
  );

export const pendingHops = (editing: Editing | null): ReadonlySet<string> =>
  new Set(
    Arr.flatMap(
      [...(editing?.frozen ?? []), ...(editing?.pending ?? [])],
      hopsOf
    )
  );

const agentChanges = (editing: Editing | null) =>
  Arr.filter(
    [...(editing?.frozen ?? []), ...(editing?.pending ?? [])],
    (change) => change.by === "agent"
  );

export const agentStructures = (editing: Editing | null): ReadonlySet<string> =>
  new Set(Arr.flatMap(agentChanges(editing), structuresOf));

export const agentHops = (editing: Editing | null): ReadonlySet<string> =>
  new Set(Arr.flatMap(agentChanges(editing), hopsOf));

export interface AgentProposal {
  readonly count: number;
  readonly reasons: ReadonlyArray<string>;
}

export const agentProposalOf = (
  editing: Editing | null
): AgentProposal | undefined => {
  const changes = agentChanges(editing);

  return Arr.isArrayNonEmpty(changes)
    ? {
        count: changes.length,
        reasons: Arr.dedupe(
          Arr.flatMap(changes, (change) =>
            change.by === "agent" && change.reason !== undefined
              ? [change.reason]
              : []
          )
        ),
      }
    : undefined;
};
