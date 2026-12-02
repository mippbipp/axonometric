import type { ChapterWorld } from "./chapter-proposals.ts";
import type { ConnectionWorld } from "./connection-proposals.ts";
import type { GroupWorld } from "./group-proposals.ts";
import type { LayoutChange, Proposals } from "./proposals.ts";
import { proposedMap } from "./proposed-map.ts";
import type { Mappable } from "./proposed-map.ts";
import type { StructureWorld } from "./structure-proposals.ts";

export interface ProposalWorlds {
  readonly chapter: ChapterWorld;
  readonly connection: ConnectionWorld;
  readonly group: GroupWorld;
  readonly structure: StructureWorld;
}

/**
 * The maps a new proposal is checked against, for the page and the server
 * alike. `proposed` is the proposed map: the accepted map with every open
 * and frozen proposal applied. `base` is the map the frozen batches make.
 * `pending` stands in for `proposals.layout`: the page passes its layout
 * edits that haven't reached the file yet.
 */
export const proposalWorlds = ({
  pending,
  proposals,
  state,
}: {
  readonly pending?: ReadonlyArray<LayoutChange> | undefined;
  readonly proposals: Proposals;
  readonly state: Mappable;
}): ProposalWorlds => {
  const proposed = proposedMap({
    proposals:
      pending === undefined ? proposals : { ...proposals, layout: pending },
    state,
  }).state;

  const base = proposedMap({ open: false, proposals, state }).state.data;

  return {
    chapter: { data: state.data, proposed: proposed.data },
    connection: { base, data: proposed.data },
    group: { base, data: proposed.data },
    structure: { data: proposed.data, layout: proposed.layout },
  };
};
