import type { DraggedProblem, StructureChange } from "@axonometric/contracts";
import { Result } from "effect";
import { useEffect } from "react";

import { useChangePreview } from "./drag-preview-context.ts";
import { structureItem } from "./proposal-items.ts";
import { useProposed } from "./proposed-context.ts";
import { useSending } from "./use-sending.ts";

export const usePropose = () => {
  const proposing = useProposed();
  const panel = useChangePreview();
  const { clear, failure, refuse, run, sending } = useSending();

  useEffect(
    () => () => {
      panel?.clear();
    },
    [panel]
  );

  const problemsOf = (change: StructureChange): ReadonlyArray<DraggedProblem> =>
    proposing?.problemsOf([structureItem(change)]) ?? [];

  const send = (
    change: StructureChange,
    done?: () => void,
    { warned = false }: { readonly warned?: boolean } = {}
  ) => {
    if (proposing === null) {
      return;
    }

    const refusal = proposing.refusalOf(change);

    if (refusal !== undefined) {
      refuse(refusal);
      panel?.show({ problems: [], refusal });

      return;
    }

    if (!warned) {
      panel?.show({ problems: problemsOf(change) });
    }
    run(
      (finish) => {
        proposing.propose(change, (outcome) => {
          if (Result.isFailure(outcome)) {
            panel?.show({ problems: [], refusal: outcome.failure });
          }

          finish(outcome);
        });
      },
      () => {
        done?.();
      }
    );
  };

  return {
    canPropose: proposing?.canPropose === true,
    clear,
    failure,
    send,
    sending,
  };
};
