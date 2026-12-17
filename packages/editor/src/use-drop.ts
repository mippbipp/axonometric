import { droppedIntoGroup, nudgeMoves } from "@axonometric/contracts";
import type {
  GridPoint,
  Placement,
  StructureChange,
} from "@axonometric/contracts";
import { Option, Result } from "effect";

import { useChangePreview } from "./drag-preview-context.ts";
import { useEditing } from "./editing-context.ts";
import { structureItem } from "./proposal-items.ts";
import { useProposed } from "./proposed-context.ts";
import { useWalkthrough } from "./walkthrough-context.ts";

export const useDrop = () => {
  const editing = useEditing();
  const proposing = useProposed();
  const panel = useChangePreview();
  const { revealed, state } = useWalkthrough();

  const proposeShown = (
    change: StructureChange,
    moved: Readonly<Record<string, Placement>>
  ) => {
    if (proposing === null) {
      return;
    }

    const refusal = proposing.refusalOf(change);

    if (refusal !== undefined) {
      panel?.show({ problems: [], refusal });

      return;
    }

    panel?.show({
      problems: proposing.problemsOf([structureItem(change)], { moved }),
    });
    proposing.propose(change, (outcome) => {
      const why = Option.getOrUndefined(Result.getFailure(outcome));

      if (why !== undefined) {
        panel?.show({ problems: [], refusal: why });
      }
    });
  };

  const showFailedWrite = (outcome: Result.Result<unknown, string>) => {
    const why = Option.getOrUndefined(Result.getFailure(outcome));

    if (why !== undefined) {
      panel?.show({ problems: [], refusal: why });
    }
  };

  const showRefused = (refused: string | undefined) => {
    if (refused !== undefined) {
      panel?.show({ problems: [], refusal: refused });
    }

    return refused;
  };

  const proposedBy = (id: string) =>
    proposing?.isOpenAdd(id) === true ? proposing : undefined;

  return {
    drop: (id: string, next: Placement): string | undefined => {
      const own = proposedBy(id);

      if (own !== undefined) {
        return showRefused(own.place(id, next, showFailedWrite));
      }

      const refusal = editing?.place(id, next);

      if (refusal !== undefined) {
        return refusal;
      }

      const group = Option.getOrUndefined(
        droppedIntoGroup({
          at: next,
          data: state.data,
          id,
          layout: state.layout,
          revealed,
        })
      );

      if (group !== undefined) {
        proposeShown({ action: "group", group, structure: id }, { [id]: next });
      }

      return undefined;
    },
    nudge: (id: string, delta: GridPoint): string | undefined => {
      const own = proposedBy(id);

      return own === undefined
        ? editing?.arrange((latest) =>
            nudgeMoves({ delta, ids: [id], placements: latest })
          )
        : showRefused(own.nudge(id, delta, showFailedWrite));
    },
    refusalOf: (id: string, next: Placement): string | undefined => {
      const own = proposedBy(id);

      return own === undefined
        ? editing?.refusalOf(id, next)
        : own.refusalOfPlace(id, next);
    },
  };
};
