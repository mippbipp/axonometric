import { chapterMarkName, marked } from "@axonometric/contracts";
import type { ChapterChange } from "@axonometric/contracts";
import { useMemo } from "react";

import { useChapterProposalsIgnoringEdit } from "./proposal-ops-context.ts";
import { useWalkthrough } from "./walkthrough-context.ts";

const nothing: ReadonlySet<string> = new Set();

const noPlays: ReadonlyArray<string> = [];

// oxlint-disable-next-line effecttsgo/missing-pipeable-signature -- a React hook, called as `useChapterMarks(chapter, action)`, never piped.
export const useChapterMarks = (
  chapter: string,
  action: ChapterChange["action"]
): ReadonlySet<string> => {
  const shown = useChapterProposalsIgnoringEdit()?.proposed;

  return shown === undefined
    ? nothing
    : marked(shown, { kind: action, name: chapterMarkName, scope: chapter });
};

export const useAcceptedPlays = (chapter: string): ReadonlyArray<string> =>
  useChapterProposalsIgnoringEdit()?.acceptedChapters.find(
    ({ id }) => id === chapter
  )?.plays ?? noPlays;

export const useChapterPendingStructures = (): ReadonlySet<string> => {
  const { stop } = useWalkthrough();
  const revealing = useChapterMarks(stop.id, "reveal");
  const hiding = useChapterMarks(stop.id, "hide");

  return useMemo(() => new Set([...revealing, ...hiding]), [revealing, hiding]);
};
