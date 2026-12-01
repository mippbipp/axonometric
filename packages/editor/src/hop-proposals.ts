import { hopOf, removedHopMark, marked } from "@axonometric/contracts";
import type { HopChange, HopProposal } from "@axonometric/contracts";
import type { Option } from "effect";
import { Array as Arr } from "effect";

import { useConnections } from "./connections-context.ts";
import { useReview } from "./review-context.ts";

export interface HopProposals {
  readonly deleted: boolean;
  readonly deletion: Option.Option<HopProposal>;
  readonly drawn: boolean;
  readonly open: ReadonlyArray<HopProposal>;
  readonly relabel: Option.Option<HopProposal>;
}

const actsOn = (id: string) => (change: HopChange) => hopOf(change) === id;

export const useHopProposals = (id: string): HopProposals | null => {
  const connections = useConnections();
  const review = useReview();

  if (connections === null) {
    return null;
  }

  const open = Arr.filter(
    Arr.flatMap(review?.entries ?? [], ({ item, status }) =>
      item.kind === "hop" && status.state === "open"
        ? [{ change: item.change, id: item.id }]
        : []
    ),
    ({ change }) => actsOn(id)(change)
  );

  return {
    deleted: marked(connections.proposed, removedHopMark).has(id),
    deletion: Arr.findFirst(open, ({ change }) => change.action === "delete"),
    drawn: Arr.some(open, ({ change }) => change.action === "add"),
    open,
    relabel: Arr.findFirst(open, ({ change }) => change.action === "relabel"),
  };
};
