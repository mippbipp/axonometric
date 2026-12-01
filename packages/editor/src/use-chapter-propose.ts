import type { ChapterChange } from "@axonometric/contracts";

import { chapterItem } from "./proposal-items.ts";
import { useChapterOps } from "./proposal-ops-context.ts";
import { useShowProblems } from "./use-propose-item.ts";
import { useSending } from "./use-sending.ts";
import { useWalkthrough } from "./walkthrough-context.ts";

export const useChapterPropose = () => {
  const ops = useChapterOps();
  const { stop } = useWalkthrough();
  const sending = useSending();
  const problems = useShowProblems();

  return {
    canPropose: ops?.canPropose === true,
    clear: sending.clear,
    failure: sending.failure,
    send: (change: ChapterChange, done?: () => void) => {
      if (ops === null) {
        return;
      }

      problems.show([chapterItem(change)], {
        chapter: stop.id,
        of: "chapter",
      });
      sending.run(
        (finish) => {
          ops.propose(change, finish);
        },
        () => {
          done?.();
        }
      );
    },
    sending: sending.sending,
  };
};
