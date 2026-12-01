import type { CompareMarks } from "@axonometric/contracts";
import { Array as Arr } from "effect";
import { createContext, use } from "react";

import { looks } from "./compare-looks.ts";

export const CompareContext = createContext<CompareMarks | null>(null);

export const useCompare = (): CompareMarks | null => use(CompareContext);

export const spokenMarks = ({
  id,
  marks,
}: {
  readonly id: string;
  readonly marks: CompareMarks | null;
}): string | undefined => {
  const found = marks?.structures.get(id);

  return found === undefined
    ? undefined
    : Arr.join(
        Arr.map(found, (mark) => looks[mark].spoken),
        ", "
      );
};
