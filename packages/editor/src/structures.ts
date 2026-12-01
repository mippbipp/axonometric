import type { Structure } from "@axonometric/contracts";
import { Array as Arr } from "effect";
import { useMemo } from "react";

import { useWalkthrough } from "./walkthrough-context.ts";

export const useStructuresById = (): ReadonlyMap<string, Structure> => {
  const { state } = useWalkthrough();

  return useMemo(
    () => new Map(Arr.map(state.data.structures, (s) => [s.id, s])),
    [state.data.structures]
  );
};

export const hasSteps = (structure: Structure | undefined) =>
  (structure?.steps?.length ?? 0) > 0;
