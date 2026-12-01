import type { ChapterChange } from "@axonometric/contracts";

import { useChapterMarks } from "./chapter-marks-context.ts";
import { useWalkthrough } from "./walkthrough-context.ts";

export interface RevealToggle {
  readonly change: ChapterChange;
  readonly label: string;
  readonly pending: boolean;
  readonly unavailable: string | undefined;
}

export const useRevealToggle = (
  structure: string
): RevealToggle | undefined => {
  const { revealed, state, stop } = useWalkthrough();
  const revealing = useChapterMarks(stop.id, "reveal");
  const hiding = useChapterMarks(stop.id, "hide");

  const own = state.data.chapters.find(({ id }) => id === stop.id);

  if (own === undefined) {
    return undefined;
  }

  const showing = revealed.has(structure) || revealing.has(structure);
  const revealsHere = own.reveals.includes(structure);

  if (!showing) {
    return {
      change: { action: "reveal", chapter: stop.id, structure },
      label: "Show in this chapter",
      pending: false,
      unavailable: undefined,
    };
  }

  return {
    change: { action: "hide", chapter: stop.id, structure },
    label: "Hide from this chapter",
    pending: hiding.has(structure),
    unavailable: revealsHere
      ? undefined
      : "An earlier chapter reveals it. Hide it there instead.",
  };
};
