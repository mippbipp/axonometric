import { Array as Arr } from "effect";

import { chaptersAfter } from "./chapter-change.ts";
import type { ChapterWorld } from "./chapter-proposals.ts";
import type { ConnectionWorld } from "./connection-proposals.ts";
import type { GroupWorld } from "./group-proposals.ts";
import type { LayoutChange, Proposals } from "./proposals.ts";
import { frozenItems, proposedMap } from "./proposed-map.ts";
import type { Mappable, ProposedMap } from "./proposed-map.ts";
import type { StructureWorld } from "./structure-proposals.ts";

export interface ProposalWorlds {
  /** The map the frozen batches make: what an open proposal lands on. */
  readonly base: Mappable;
  readonly chapter: ChapterWorld;
  readonly connection: ConnectionWorld;
  readonly group: GroupWorld;
  /** The proposed map. */
  readonly proposed: ProposedMap<Mappable>;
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
  });

  const { data } = proposed.state;
  const base = proposedMap({ open: false, proposals, state }).state;

  const chapters = chaptersAfter({
    changes: Arr.flatMap(frozenItems(proposals), (item) =>
      item.kind === "chapter" ? [item.change] : []
    ),
    chapters: state.data.chapters,
  });

  return {
    base,
    chapter: { data: { ...base.data, chapters }, proposed: data },
    connection: { base: base.data, data },
    group: { base: base.data, data },
    proposed,
    structure: { accepted: state.data, data, layout: proposed.state.layout },
  };
};
