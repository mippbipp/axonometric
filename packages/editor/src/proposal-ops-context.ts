import type {
  Chapter,
  ChangeId,
  ChapterChange,
  ChapterProposal,
  GroupChange,
  GroupProposal,
  ProposedMap,
} from "@axonometric/contracts";
import { createContext, use } from "react";

import { useWhileEditOn } from "./edit-context.ts";
import type { ReviewDone } from "./served-store.ts";

export interface GroupMember {
  readonly id: ChangeId;
  readonly structure: string;
}

export interface GroupOps {
  readonly discard: (id: ChangeId, done: ReviewDone<ChangeId>) => void;
  readonly open: ReadonlyArray<GroupProposal>;
  readonly propose: (
    change: GroupChange,
    members: ReadonlyArray<GroupMember>,
    done: ReviewDone<ChangeId>
  ) => void;
}

export interface ChapterOps {
  readonly discard: (id: ChangeId, done: ReviewDone<ChangeId>) => void;
  readonly open: ReadonlyArray<ChapterProposal>;
  readonly propose: (change: ChapterChange, done: ReviewDone<ChangeId>) => void;
}

export interface ProposalOps {
  readonly acceptedChapters: ReadonlyArray<Pick<Chapter, "id" | "plays">>;
  readonly canPropose: boolean;
  readonly chapters: ChapterOps;
  readonly groups: GroupOps;
  readonly proposed: Pick<ProposedMap, "marks">;
}

export const ProposalOpsContext = createContext<ProposalOps | null>(null);

export const useProposalOps = (): ProposalOps | null =>
  useWhileEditOn(use(ProposalOpsContext));

export const useChapterProposalsIgnoringEdit = (): Pick<
  ProposalOps,
  "proposed" | "acceptedChapters"
> | null => use(ProposalOpsContext);

export const useGroupOps = (): (GroupOps & { canPropose: boolean }) | null => {
  const ops = useProposalOps();

  return ops === null ? null : { ...ops.groups, canPropose: ops.canPropose };
};

export const useChapterOps = ():
  | (ChapterOps & { canPropose: boolean })
  | null => {
  const ops = useProposalOps();

  return ops === null ? null : { ...ops.chapters, canPropose: ops.canPropose };
};
