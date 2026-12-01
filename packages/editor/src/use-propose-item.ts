import type { BatchItem, CheckScope } from "@axonometric/contracts";
import { useEffect, useRef } from "react";

import { useChangePreview } from "./drag-preview-context.ts";
import { useProposed } from "./proposed-context.ts";

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a React hook, called as `useItemPreview(items, scope)`, never piped.
export const useItemPreview = (
  items: ReadonlyArray<BatchItem>,
  scope: CheckScope
) => {
  const proposing = useProposed();
  const panel = useChangePreview();
  const sent = useRef(false);

  useEffect(() => {
    if (sent.current) {
      return;
    }

    if (proposing === null || items.length === 0) {
      panel?.clear();

      return;
    }

    panel?.show({ problems: proposing.problemsOf(items, { scope }) });
  }, [items, scope, panel, proposing]);

  useEffect(
    () => () => {
      if (!sent.current) {
        panel?.clear();
      }
    },
    [panel]
  );

  return {
    keep: () => {
      sent.current = true;
      panel?.show({
        problems: proposing?.problemsOf(items, { scope }) ?? [],
      });
    },
  };
};

export const useShowProblems = () => {
  const proposing = useProposed();
  const panel = useChangePreview();

  return {
    refuse: (refusal: string) => {
      panel?.show({ problems: [], refusal });
    },
    show: (items: ReadonlyArray<BatchItem>, scope: CheckScope) => {
      panel?.show({
        problems: proposing?.problemsOf(items, { scope }) ?? [],
      });
    },
  };
};
