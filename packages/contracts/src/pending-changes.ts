import {
  Array as Arr,
  Match,
  Option,
  Predicate,
  Result,
  String as Str,
} from "effect";
import { dual } from "effect/Function";

import { engineerTakesOver } from "./agent-changes.ts";
import { appendMove } from "./arrange.ts";
import type { Placements } from "./arrange.ts";
import { restoreChanges } from "./diff.ts";
import type { MapSnapshot } from "./diff.ts";
import type { GridPoint, Layout, Placement } from "./layout.ts";
import type { MapState } from "./map-state.ts";
import type { MapProblem } from "./problems.ts";
import {
  agentChangeMade,
  applyLayoutChanges,
  discardChanges,
  emptyProposals,
  layoutRefusal,
  placeRoute,
  placeStructure,
  sameLayoutChanges,
  withCarriedRoutes,
} from "./proposals.ts";
import type {
  ChangeId,
  LayoutChange,
  Proposals,
  StructureMove,
} from "./proposals.ts";
import { layoutUnderProposals } from "./proposed-map.ts";
import type { ProposalRefused } from "./review-server.ts";
import { frozenRefusal, frozenWriteRefusal } from "./review.ts";
import type {
  Accepted,
  LayoutChangeRefused,
  MapFilesUnreadable,
  StaleProposals,
} from "./server.ts";
import {
  dropConflicted,
  emptyHistory,
  observeFile,
  pushStep,
  redoStep,
  replayStep,
  stepOf,
  undoStep,
} from "./undo-history.ts";
import type { StepDirection, UndoHistory, UndoStep } from "./undo-history.ts";

export interface EditNotice {
  readonly kind: "conflict" | "refused" | "failed" | "info";
  readonly message: string;
}

export type Arrangement = (
  placements: Placements
) => ReadonlyArray<StructureMove>;

export type PendingEdit =
  | {
      readonly _tag: "Place";
      readonly next: Placement;
      readonly structure: string;
    }
  /** Moves, nudges, aligns or distributes a set as one change. */
  | { readonly _tag: "Arrange"; readonly plan: Arrangement }
  /** Gives a hop a route override, or puts it back on automatic with `null`. */
  | {
      readonly _tag: "Reroute";
      readonly hop: string;
      readonly points: ReadonlyArray<GridPoint> | null;
    }
  /** Removes pending changes, such as one change or an agent group, as one step. */
  | {
      readonly _tag: "Discard";
      readonly changes: Arr.NonEmptyReadonlyArray<ChangeId>;
    }
  | { readonly _tag: "Restore"; readonly revision: MapSnapshot };

export type WriteAnswer<A> =
  | { readonly _tag: "Saved"; readonly value: A }
  /** A success whose body didn't decode. */
  | { readonly _tag: "Garbled" }
  | {
      readonly _tag: "Refused";
      readonly refusal:
        | StaleProposals
        | LayoutChangeRefused
        | MapFilesUnreadable
        | ProposalRefused;
    }
  /** A failure the page doesn't know. */
  | {
      readonly _tag: "Unexplained";
      readonly status: number;
      readonly text: string;
    }
  | { readonly _tag: "Unreachable" };

type Edit = (
  changes: ReadonlyArray<LayoutChange>,
  accepted: Layout
) => ReadonlyArray<LayoutChange>;

/**
 * A write of the whole pending list, asked for and not answered. The page
 * sends `layout` based on file revision `base`.
 */
export interface LayoutWrite {
  /** The file revision the write is based on, fixed when it was made. */
  readonly base: number;
  /** The history as it was before this write, to put back if it fails. */
  readonly historyBefore: UndoHistory;
  /** The whole list the write sets. */
  readonly layout: ReadonlyArray<LayoutChange>;
  /** What made the write, which says how to make it again on a fresher list. */
  readonly made: Made;
}

type Made =
  | { readonly _tag: "Edit"; readonly edit: Edit }
  | {
      readonly _tag: "Step";
      readonly direction: StepDirection;
      readonly step: UndoStep;
    }
  | { readonly _tag: "Retry" };

/** A write the page sends to the server, one at a time in this order. */
export type PendingWrite =
  | { readonly _tag: "Layout"; readonly write: LayoutWrite }
  /**
   * Accepts the pending changes with these ids, or all of them. It is based
   * on the file revision the session holds when its turn comes.
   */
  | {
      readonly _tag: "Accept";
      readonly ids: "all" | Arr.NonEmptyReadonlyArray<ChangeId>;
      readonly message: string;
    };

export interface PendingSession {
  /**
   * Whether an accept is waiting for the saves before it, or on its way.
   * Edits are refused meanwhile, because they'd be saved over the changes
   * the accept takes.
   */
  readonly accepting: boolean;
  /**
   * The edits the engineer can undo and redo. Each is replayed on the list
   * as it is then, so a write by someone else to other targets keeps them.
   */
  readonly history: UndoHistory;
  /** Makes the id of each change an edit adds. */
  readonly newId: () => ChangeId;
  /** Why the last edit didn't save, until the next edit. */
  readonly notice: EditNotice | null;
  /** What the page shows: what's saved, with any write still on its way. */
  readonly pending: ReadonlyArray<LayoutChange>;
  /** The layout writes asked for and not answered, oldest first. */
  readonly queue: ReadonlyArray<LayoutWrite>;
  /**
   * The last good map, with what `proposals.json` held at last word. Its
   * layout is the accepted layout the history last heard of.
   */
  readonly state: MapState;
}

export type PendingInput =
  | { readonly _tag: "Apply"; readonly edit: PendingEdit }
  | { readonly _tag: "Undo" }
  | { readonly _tag: "Redo" }
  | { readonly _tag: "Receive"; readonly state: MapState }
  /**
   * A new `proposals.json` from the server, which sends it alone while the
   * map files don't make a map.
   */
  | { readonly _tag: "ReceiveProposals"; readonly proposals: Proposals }
  | {
      readonly _tag: "Written";
      readonly answer: WriteAnswer<Proposals>;
      readonly write: LayoutWrite;
    }
  | {
      readonly _tag: "Accept";
      readonly ids: "all" | Arr.NonEmptyReadonlyArray<ChangeId>;
      readonly message: string;
    }
  | { readonly _tag: "Accepted"; readonly answer: WriteAnswer<Accepted> }
  /**
   * What `proposals.json` holds after one of the page's other writes, such
   * as a note. `endsUndo` when it moved layout changes, as a freeze does.
   */
  | {
      readonly _tag: "Reviewed";
      readonly endsUndo: boolean;
      readonly proposals: Proposals;
    };

export interface PendingOutcome {
  readonly refusal: string | undefined;
  readonly session: PendingSession;
  readonly writes: ReadonlyArray<PendingWrite>;
}

export interface PendingView {
  readonly accepting: boolean;
  readonly canRedo: boolean;
  readonly canUndo: boolean;
  readonly notice: EditNotice | null;
  /**
   * The pending layout changes the page shows: those saved, with any edit
   * still on its way to the server.
   */
  readonly pending: ReadonlyArray<LayoutChange>;
  readonly state: MapState;
}

const historyDepth = 100;

const proposalsOf = (state: MapState): Proposals =>
  state.proposals ?? emptyProposals;

const savedLayout = (state: MapState) => proposalsOf(state).layout;

const fileRevision = (state: MapState) => proposalsOf(state).revision;

/** A session on the map the page was served with. */
export const startPending = ({
  initial,
  newId,
}: {
  readonly initial: MapState;
  readonly newId: () => ChangeId;
}): PendingSession => ({
  accepting: false,
  history: emptyHistory,
  newId,
  notice: null,
  pending: savedLayout(initial),
  queue: [],
  state: initial,
});

export const pendingView = (session: PendingSession): PendingView => ({
  accepting: session.accepting,
  canRedo: session.history.future.length > 0,
  canUndo: session.history.past.length > 0,
  notice: session.notice,
  pending: session.pending,
  state: session.state,
});

/**
 * Whether `write` is still to be sent. A failure or conflict drops the
 * queue, and a write waiting for its turn then has nothing to send.
 */
export const isQueued: {
  (write: LayoutWrite): (session: PendingSession) => boolean;
  (session: PendingSession, write: LayoutWrite): boolean;
} = dual(2, (session: PendingSession, write: LayoutWrite) =>
  session.queue.includes(write)
);

const clearedHistoryMessage =
  "Accepted changes can't be undone. Edits before this point are cleared from undo.";

const stepConflictMessage =
  "The pending changes changed on disk since your last edit, so nothing was undone or redone. The page shows what's saved. That step is cleared from undo, with any earlier step on the same structures or hops, and your other steps are kept.";

const acceptingMessage =
  "Accepting the pending changes. Make this edit once that's saved.";

const acceptConflictMessage =
  "The pending changes changed on disk before this accept. The page now shows what's pending. Accept again if the changes are still right.";

const conflictMessage = (reason: Option.Option<string>) =>
  `The pending changes changed on disk before this edit saved. The page now shows what's saved. ${Option.match(
    reason,
    {
      onNone: () => "Make the edit again.",
      onSome: (why) => `Your edit no longer fits: ${why}`,
    }
  )}`;

const problemsText = (problems: ReadonlyArray<MapProblem>) =>
  Arr.join(
    Arr.map(problems, (problem) => problem.message),
    " "
  );

type Refusal = Extract<WriteAnswer<unknown>, { _tag: "Refused" }>["refusal"];

const noticeOf = Match.type<Refusal>().pipe(
  Match.tagsExhaustive({
    LayoutChangeRefused: ({ reason }): EditNotice => ({
      kind: "refused",
      message: reason,
    }),
    MapFilesUnreadable: ({ problems }): EditNotice => ({
      kind: "failed",
      message: `The edit wasn't saved: ${problemsText(problems)}`,
    }),
    ProposalRefused: ({ reason }): EditNotice => ({
      kind: "refused",
      message: reason,
    }),
    StaleProposals: (): EditNotice => ({
      kind: "conflict",
      message: conflictMessage(Option.none()),
    }),
  })
);

const withFreshestProposals = (
  current: MapState,
  incoming: MapState
): MapState =>
  fileRevision(incoming) < fileRevision(current)
    ? { ...incoming, proposals: proposalsOf(current) }
    : incoming;

const baseLayout = ({ state }: PendingSession) =>
  layoutUnderProposals({
    data: state.data,
    layout: state.layout,
    proposals: proposalsOf(state),
  });

const settled = (session: PendingSession): PendingOutcome => ({
  refusal: undefined,
  session,
  writes: [],
});

const show = (
  session: PendingSession,
  next: {
    readonly notice?: EditNotice | null;
    readonly pending?: ReadonlyArray<LayoutChange>;
    readonly state?: MapState;
  }
): PendingSession => {
  const observed = Option.map(Option.fromUndefinedOr(next.state), (state) =>
    observeFile({
      acceptedChanged: state.layout.revision !== session.state.layout.revision,
      history: session.history,
    })
  );

  const cleared = Option.exists(observed, ({ cleared: was }) => was);

  const notice: EditNotice | null =
    cleared && (next.notice ?? null) === null
      ? { kind: "info", message: clearedHistoryMessage }
      : next.notice === undefined
        ? session.notice
        : next.notice;

  return {
    ...session,
    history: Option.match(observed, {
      onNone: () => session.history,
      onSome: ({ history }) => history,
    }),
    notice,
    pending: next.pending ?? session.pending,
    state: next.state ?? session.state,
  };
};

const pendingAfter = (session: PendingSession, state: MapState) =>
  session.queue.length === 0 ? savedLayout(state) : session.pending;

const receive = (session: PendingSession, incoming: MapState) => {
  const state = withFreshestProposals(session.state, incoming);

  return show(session, { pending: pendingAfter(session, state), state });
};

const adopt = ({
  notice,
  proposals,
  session,
  restore = session.history,
}: {
  readonly notice: EditNotice | null;
  readonly proposals: Proposals;
  readonly restore?: UndoHistory;
  readonly session: PendingSession;
}) =>
  show(
    { ...session, history: restore, queue: [] },
    {
      notice,
      pending: proposals.layout,
      state: { ...session.state, proposals },
    }
  );

const failed = (
  session: PendingSession,
  message: string,
  restore: UndoHistory
) =>
  show(
    { ...session, history: restore, queue: [] },
    { notice: { kind: "failed", message }, pending: savedLayout(session.state) }
  );

const enqueue = (
  session: PendingSession,
  write: LayoutWrite
): PendingOutcome => ({
  refusal: undefined,
  session: show(
    { ...session, queue: [...session.queue, write] },
    { pending: write.layout }
  ),
  writes: [{ _tag: "Layout", write }],
});

type RerunFailure =
  | {
      readonly _tag: "Conflicted";
      readonly direction: StepDirection;
      readonly step: UndoStep;
    }
  | { readonly _tag: "Refused"; readonly reason: string };

interface Rerun {
  readonly failure: Option.Option<RerunFailure>;
  readonly layout: ReadonlyArray<LayoutChange>;
}

const madeAgain = (
  made: Made,
  changes: ReadonlyArray<LayoutChange>,
  accepted: Layout
): Result.Result<ReadonlyArray<LayoutChange>, RerunFailure> =>
  Match.valueTags(made, {
    Edit: ({ edit }) => Result.succeed(edit(changes, accepted)),
    Retry: () => Result.succeed(changes),
    Step: ({ direction, step }) =>
      Result.fromOption(
        replayStep({ current: changes, direction, step }),
        (): RerunFailure => ({ _tag: "Conflicted", direction, step })
      ),
  });

const recover = (
  session: PendingSession,
  stale: LayoutWrite,
  fresh: Proposals
): PendingOutcome => {
  const accepted = baseLayout(session);

  const start: Rerun = { failure: Option.none(), layout: fresh.layout };

  const rerun = Arr.reduce(session.queue, start, (so, { made }): Rerun => {
    if (Option.isSome(so.failure)) {
      return so;
    }

    const again = Result.flatMap(
      madeAgain(made, so.layout, accepted),
      (after) =>
        Option.match(
          layoutRefusal({
            accepted,
            after,
            before: so.layout,
            hops: session.state.data.hops,
          }),
          {
            onNone: () => Result.succeed(after),
            onSome: (reason): Result.Result<never, RerunFailure> =>
              Result.fail({ _tag: "Refused", reason }),
          }
        )
    );

    return Result.match(again, {
      onFailure: (failure) => ({ ...so, failure: Option.some(failure) }),
      onSuccess: (layout) => ({ ...so, layout }),
    });
  });

  const conflicted = (notice: string, restore: UndoHistory) =>
    settled(
      adopt({
        notice: { kind: "conflict", message: notice },
        proposals: fresh,
        restore,
        session,
      })
    );

  if (Option.isSome(rerun.failure)) {
    return Match.valueTags(rerun.failure.value, {
      Conflicted: ({ direction, step }) =>
        conflicted(
          stepConflictMessage,
          dropConflicted({ direction, history: stale.historyBefore, step })
        ),
      Refused: ({ reason }) =>
        conflicted(conflictMessage(Option.some(reason)), stale.historyBefore),
    });
  }

  if (Predicate.isTagged(stale.made, "Retry")) {
    return conflicted(conflictMessage(Option.none()), stale.historyBefore);
  }

  return enqueue(adopt({ notice: null, proposals: fresh, session }), {
    base: fresh.revision,
    historyBefore: stale.historyBefore,
    layout: rerun.layout,
    made: { _tag: "Retry" },
  });
};

const written = (
  session: PendingSession,
  write: LayoutWrite,
  answer: WriteAnswer<Proposals>
): PendingOutcome => {
  const fail = (message: string) =>
    settled(failed(session, message, write.historyBefore));

  return Match.valueTags(answer, {
    Garbled: () =>
      fail("The server's answer didn't make sense. Reload the page."),
    Refused: ({ refusal }) =>
      Match.valueTags(refusal, {
        LayoutChangeRefused: (refused) =>
          settled(
            adopt({
              notice: noticeOf(refused),
              proposals: refused.proposals,
              restore: write.historyBefore,
              session,
            })
          ),
        MapFilesUnreadable: (refused) => fail(noticeOf(refused).message),
        ProposalRefused: (refused) => fail(noticeOf(refused).message),
        StaleProposals: ({ proposals }) => recover(session, write, proposals),
      }),
    Saved: ({ value: proposals }) => {
      const queue = Arr.filter(session.queue, (queued) => queued !== write);

      const state = withFreshestProposals(session.state, {
        ...session.state,
        proposals,
      });

      const kept = { ...session, queue };

      return settled(show(kept, { pending: pendingAfter(kept, state), state }));
    },
    Unexplained: ({ status, text }) =>
      fail(`The server refused the edit (${status}): ${Str.trim(text)}`),
    Unreachable: () =>
      fail(
        "The edit wasn't saved: the server didn't answer. It may have stopped."
      ),
  });
};

const accepted = (
  session: PendingSession,
  answer: WriteAnswer<Accepted>
): PendingSession => {
  const fail = (message: string) => failed(session, message, session.history);

  return Match.valueTags(answer, {
    Garbled: () =>
      fail("The server's answer didn't make sense. Reload the page."),
    Refused: ({ refusal }) =>
      Match.valueTags(refusal, {
        LayoutChangeRefused: (refused) =>
          adopt({
            notice: noticeOf(refused),
            proposals: refused.proposals,
            session,
          }),
        MapFilesUnreadable: (refused) => fail(noticeOf(refused).message),
        ProposalRefused: (refused) => fail(noticeOf(refused).message),
        StaleProposals: ({ proposals }) =>
          adopt({
            notice: { kind: "conflict", message: acceptConflictMessage },
            proposals,
            session,
          }),
      }),
    Saved: ({ value: { layout, proposals } }) =>
      show(session, {
        notice: session.notice?.kind === "info" ? session.notice : null,
        pending: proposals.layout,
        state: { ...session.state, layout, proposals },
      }),
    Unexplained: ({ status, text }) =>
      fail(`The server refused the accept (${status}): ${Str.trim(text)}`),
    Unreachable: () =>
      fail(
        "The accept wasn't saved: the server didn't answer. It may have stopped."
      ),
  });
};

const reviewed = (
  session: PendingSession,
  proposals: Proposals,
  endsUndo: boolean
) => {
  const state = withFreshestProposals(session.state, {
    ...session.state,
    proposals,
  });

  const kept = {
    ...session,
    history: endsUndo ? emptyHistory : session.history,
  };

  return show(kept, {
    notice: null,
    pending: pendingAfter(kept, state),
    state,
  });
};

const arranging = (session: PendingSession, plan: Arrangement): Edit => {
  const { newId } = session;
  const { hops } = session.state.data;
  const id = newId();
  const reroutes = new Map<string, ChangeId>();

  const rerouteId = (hop: string) => {
    const made = reroutes.get(hop) ?? newId();

    reroutes.set(hop, made);

    return made;
  };

  return (changes, base) => {
    const shown = applyLayoutChanges(base, changes);
    const moves = plan(shown.structures);

    const carried = Arr.filter(
      withCarriedRoutes({
        changes: appendMove({ changes: [], id, moves }),
        hops,
        id: rerouteId,
        layout: shown,
      }),
      (change) => change.kind === "reroute"
    );

    return Arr.reduce(
      carried,
      appendMove({ changes, id, moves }),
      (so, change) =>
        change.kind === "reroute"
          ? placeRoute({
              accepted: base,
              changes: so,
              hop: change.target.id,
              newId: () => change.id,
              points: change.points,
            })
          : so
    );
  };
};

const placing = (
  { newId }: PendingSession,
  structure: string,
  next: Placement
): Edit => {
  const ids = [newId(), newId()];

  return (changes, base) => {
    let used = 0;

    return placeStructure({
      accepted: base,
      changes,
      id: structure,
      newId: () => {
        const made = ids[used] ?? newId();

        used += 1;

        return made;
      },
      next,
    });
  };
};

const rerouting = (
  { newId }: PendingSession,
  hop: string,
  points: ReadonlyArray<GridPoint> | null
): Edit => {
  const id = newId();

  return (changes, base) =>
    placeRoute({ accepted: base, changes, hop, newId: () => id, points });
};

const restoring = (session: PendingSession, revision: MapSnapshot): Edit => {
  const base = session.newId();
  const current = session.state.data;

  return (changes, layout) => {
    let used = 0;

    return restoreChanges({
      accepted: layout,
      changes,
      current,
      newId: () => {
        used += 1;

        return `${base}-${used}`;
      },
      revision,
    });
  };
};

const reservedIds = (newId: () => ChangeId) => {
  const made: Array<ChangeId> = [];

  return () => {
    let used = 0;

    return () => {
      const id = made[used] ?? newId();

      made[used] = id;
      used += 1;

      return id;
    };
  };
};

const takingOver = (session: PendingSession, edit: Edit): Edit => {
  const ids = reservedIds(session.newId);

  return (changes, base) =>
    engineerTakesOver({
      after: edit(changes, base),
      base,
      before: changes,
      newId: ids(),
    });
};

interface EditPlan {
  readonly edit: Edit;
  readonly showsRefusal: boolean;
  readonly skipUnchanged: boolean;
}

const planOf = (session: PendingSession, input: PendingEdit): EditPlan =>
  Match.valueTags(input, {
    Arrange: ({ plan }) => ({
      edit: takingOver(session, arranging(session, plan)),
      showsRefusal: true,
      skipUnchanged: true,
    }),
    Discard: ({ changes: ids }) => ({
      edit: (changes: ReadonlyArray<LayoutChange>) =>
        discardChanges(changes, ids),
      showsRefusal: false,
      skipUnchanged: false,
    }),
    Place: ({ next, structure }) => ({
      edit: takingOver(session, placing(session, structure, next)),
      showsRefusal: true,
      skipUnchanged: false,
    }),
    Reroute: ({ hop, points }) => ({
      edit: takingOver(session, rerouting(session, hop, points)),
      showsRefusal: true,
      skipUnchanged: true,
    }),
    Restore: ({ revision }) => ({
      edit: takingOver(session, restoring(session, revision)),
      showsRefusal: false,
      skipUnchanged: true,
    }),
  });

const refusalOfList = (
  session: PendingSession,
  {
    accepted: base,
    after,
    before,
  }: {
    readonly accepted: Layout;
    readonly after: ReadonlyArray<LayoutChange>;
    readonly before: ReadonlyArray<LayoutChange>;
  }
) =>
  Option.orElse(
    frozenWriteRefusal({ after, proposals: proposalsOf(session.state) }),
    () =>
      layoutRefusal({
        accepted: base,
        after,
        before,
        hops: session.state.data.hops,
      })
  );

const tryEdit = (session: PendingSession, edit: Edit) => {
  const base = baseLayout(session);
  const before = session.pending;
  const after = edit(before, base);

  return {
    after,
    refusal: refusalOfList(session, { accepted: base, after, before }),
  };
};

const frozenOf = (session: PendingSession, edit: PendingEdit) =>
  Predicate.isTagged(edit, "Discard")
    ? Arr.findFirst(edit.changes, (id) =>
        frozenRefusal(proposalsOf(session.state), id)
      )
    : Option.none();

/**
 * Why `edit` would be refused, or `undefined` when it wouldn't, without
 * changing anything.
 */
export const pendingRefusal: {
  (edit: PendingEdit): (session: PendingSession) => string | undefined;
  (session: PendingSession, edit: PendingEdit): string | undefined;
} = dual(2, (session: PendingSession, edit: PendingEdit): string | undefined =>
  Option.getOrUndefined(
    Option.orElse(
      frozenOf(session, edit),
      () => tryEdit(session, planOf(session, edit).edit).refusal
    )
  )
);

const submit = (
  session: PendingSession,
  {
    after,
    made,
    next,
  }: {
    readonly after: ReadonlyArray<LayoutChange>;
    readonly made: Made;
    readonly next: UndoHistory;
  }
): PendingOutcome => {
  const last = session.queue.at(-1);

  const queued = enqueue(
    { ...session, history: next },
    {
      base: last === undefined ? fileRevision(session.state) : last.base + 1,
      historyBefore: session.history,
      layout: after,
      made,
    }
  );

  return { ...queued, session: show(queued.session, { notice: null }) };
};

const refused = (session: PendingSession, refusal: string): PendingOutcome => ({
  refusal,
  session,
  writes: [],
});

const apply = (session: PendingSession, input: PendingEdit): PendingOutcome => {
  const frozen = frozenOf(session, input);

  if (Option.isSome(frozen)) {
    return refused(session, frozen.value);
  }

  const { edit, showsRefusal, skipUnchanged } = planOf(session, input);
  const { after, refusal } = tryEdit(session, edit);
  const same = sameLayoutChanges(session.pending, after);

  if (skipUnchanged && same) {
    return settled(session);
  }

  const why = session.accepting ? Option.some(acceptingMessage) : refusal;

  if (Option.isSome(why)) {
    return refused(
      showsRefusal
        ? show(session, { notice: { kind: "refused", message: why.value } })
        : session,
      why.value
    );
  }

  const next = Option.match(stepOf({ after, before: session.pending }), {
    onNone: () => session.history,
    onSome: (step) =>
      pushStep({ cap: historyDepth, history: session.history, step }),
  });

  return submit(session, { after, made: { _tag: "Edit", edit }, next });
};

const stepThrough = (
  session: PendingSession,
  direction: StepDirection
): PendingOutcome => {
  const stepped = (direction === "undo" ? undoStep : redoStep)(session.history);

  if (Option.isNone(stepped)) {
    return settled(session);
  }

  const { history: next, step } = stepped.value;
  const before = session.pending;
  const replayed = replayStep({ current: before, direction, step });

  if (Option.isNone(replayed)) {
    return settled(
      show(
        {
          ...session,
          history: dropConflicted({
            direction,
            history: session.history,
            step,
          }),
        },
        { notice: { kind: "conflict", message: stepConflictMessage } }
      )
    );
  }

  const after = replayed.value;

  const broughtBack = agentChangeMade({
    after,
    before: savedLayout(session.state),
  });

  const refusal = Option.orElse(
    Option.map(
      broughtBack,
      ({ id }) =>
        `This step would bring back the agent's change ${id}, which only the agent can propose. Nothing was undone or redone.`
    ),
    () =>
      refusalOfList(session, {
        accepted: baseLayout(session),
        after,
        before,
      })
  );

  if (Option.isSome(refusal)) {
    return settled(
      show(session, { notice: { kind: "refused", message: refusal.value } })
    );
  }

  return submit(session, {
    after,
    made: { _tag: "Step", direction, step },
    next,
  });
};

const accept = (
  session: PendingSession,
  ids: "all" | Arr.NonEmptyReadonlyArray<ChangeId>,
  message: string
): PendingOutcome =>
  session.accepting || session.pending.length === 0
    ? settled(session)
    : {
        refusal: undefined,
        session: show({ ...session, accepting: true }, { notice: null }),
        writes: [{ _tag: "Accept", ids, message }],
      };

/**
 * The session after `input`, with the writes it asks the page to send, in
 * order and one at a time, and why an edit was refused.
 *
 * Undo and redo replay the engineer's edit on the list as it is then, so
 * what someone else wrote since to other targets stays. A step whose
 * targets they changed is refused with a conflict and cleared from undo.
 * Accepting a change ends the history.
 */
export const stepPending: {
  (input: PendingInput): (session: PendingSession) => PendingOutcome;
  (session: PendingSession, input: PendingInput): PendingOutcome;
} = dual(2, (session: PendingSession, input: PendingInput): PendingOutcome =>
  Match.valueTags(input, {
    Accept: ({ ids, message }) => accept(session, ids, message),
    Accepted: ({ answer }) =>
      settled({ ...accepted(session, answer), accepting: false }),
    Apply: ({ edit }) => apply(session, edit),
    Receive: ({ state }) => settled(receive(session, state)),
    ReceiveProposals: ({ proposals }) =>
      settled(receive(session, { ...session.state, proposals })),
    Redo: () => stepThrough(session, "redo"),
    Reviewed: ({ endsUndo, proposals }) =>
      settled(reviewed(session, proposals, endsUndo)),
    Undo: () => stepThrough(session, "undo"),
    Written: ({ answer, write }) => written(session, write, answer),
  })
);
