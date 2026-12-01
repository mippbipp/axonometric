import { usePageKey } from "./page-key.ts";
import { useSelection } from "./selection-context.ts";
import { useWalkthrough } from "./walkthrough-context.ts";

export const useChapterKeys = () => {
  const { back, next } = useWalkthrough();
  const { comeOut, inside } = useSelection();

  usePageKey("]", next);
  usePageKey("[", back);
  usePageKey("arrowright", next, { when: () => inside === null });
  usePageKey("arrowleft", inside === null ? back : comeOut);
};
