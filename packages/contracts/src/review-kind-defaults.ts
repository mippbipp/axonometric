import { Option } from "effect";

import type { BatchItem, Verdict } from "./proposals.ts";
import type { KindSpec, Touches } from "./review-kinds.ts";

export const touchesNothing: Touches = {
  hops: [],
  marks: [],
  structures: [],
};

export const asRefusal = (verdict: Verdict): Option.Option<string> =>
  verdict.verdict === "changed" && verdict.as !== undefined
    ? Option.some(
        "--as gives a new structure the id you used for it in data.mjs. This item adds no structure."
      )
    : Option.none();

export const plain = <I extends BatchItem>(): Pick<
  KindSpec<I>,
  | "appliesToData"
  | "touches"
  | "commitRefusal"
  | "verdictRefusal"
  | "renames"
  | "retargeted"
  | "section"
> => ({
  appliesToData: (_item, map) => map,
  commitRefusal: () => Option.none(),
  renames: () => [],
  retargeted: (item) => item,
  section: "diagram",
  touches: () => touchesNothing,
  verdictRefusal: (_item, verdict) => asRefusal(verdict),
});

/** The name of the mark for structures proposed for deletion, in `Touches.marks`. */
export const removedMark = "removed";
