import { Array as Arr, Match, Option, Predicate, Result } from "effect";

import {
  acceptLayoutChanges,
  agentHeldWriteRefusal,
  emptyProposals,
  agentChangeRefusal,
  frozenLayoutChanges,
  frozenWriteRefusal,
  isQueued,
  LayoutChangeRefused,
  layoutRefusal,
  layoutUnderProposals,
  pendingView,
  proposeAgentChange,
  sameLayoutChanges,
  StaleProposals,
  startPending,
  stepPending,
} from "../src/index.ts";
import type {
  Accepted,
  AgentProposal,
  ChangeId,
  LayoutChange,
  MapState,
  PendingInput,
  PendingView,
  PendingWrite,
  Proposals,
  WriteAnswer,
} from "../src/index.ts";

export interface Sent {
  readonly baseFileRevision: number;
  readonly layout: ReadonlyArray<LayoutChange>;
}

export interface InMemoryPage {
  readonly dispatch: (input: PendingInput) => string | undefined;
  readonly server: {
    readonly propose: (
      proposal: AgentProposal,
      reason: string
    ) => string | undefined;
    readonly replaceProposals: (
      proposals: Proposals,
      { mapBroken }: { readonly mapBroken: boolean }
    ) => void;
    readonly sent: () => ReadonlyArray<Sent>;
    readonly state: () => MapState;
    readonly writeLayout: (layout: ReadonlyArray<LayoutChange>) => void;
  };
  readonly settle: () => void;
  readonly view: () => PendingView;
}

export const countingIds = (): (() => ChangeId) => {
  let made = 0;

  return () => {
    made += 1;

    return `c${made}`;
  };
};

const proposalsOf = (state: MapState) => state.proposals ?? emptyProposals;

export const inMemoryPage = (initial: MapState): InMemoryPage => {
  let server: MapState = initial;
  let session = startPending({ initial, newId: countingIds() });
  const waiting: Array<PendingWrite> = [];
  const sent: Array<Sent> = [];

  const dispatch = (input: PendingInput) => {
    const stepped = stepPending(session, input);

    ({ session } = stepped);
    waiting.push(...stepped.writes);

    return stepped.refusal;
  };

  const tell = () => {
    dispatch({ _tag: "Receive", state: server });
  };

  const putLayout = (write: Sent): WriteAnswer<Proposals> => {
    const current = proposalsOf(server);

    if (write.baseFileRevision !== current.revision) {
      return {
        _tag: "Refused",
        refusal: StaleProposals.make({ proposals: current }),
      };
    }

    const listed = { after: write.layout, before: current.layout };

    const asAgent = Option.orElse(agentChangeRefusal(listed), () =>
      agentHeldWriteRefusal(listed)
    );

    const refusal = Option.orElse(
      Option.orElse(asAgent, () =>
        frozenWriteRefusal({ after: write.layout, proposals: current })
      ),
      () =>
        layoutRefusal({
          accepted: layoutUnderProposals({
            data: server.data,
            layout: server.layout,
            proposals: current,
          }),
          after: write.layout,
          before: current.layout,
          hops: server.data.hops,
        })
    );

    if (Option.isSome(refusal)) {
      return {
        _tag: "Refused",
        refusal: LayoutChangeRefused.make({
          proposals: current,
          reason: refusal.value,
        }),
      };
    }

    const next = {
      ...current,
      layout: write.layout,
      revision: current.revision + 1,
    };

    server = { ...server, proposals: next };

    return { _tag: "Saved", value: next };
  };

  const accept = (
    ids: "all" | ReadonlyArray<ChangeId>
  ): WriteAnswer<Accepted> => {
    const current = proposalsOf(server);

    const result = acceptLayoutChanges({
      hops: server.data.hops,
      ids,
      layout: server.layout,
      pending: current.layout,
    });

    if (Result.isFailure(result)) {
      return {
        _tag: "Refused",
        refusal: LayoutChangeRefused.make({
          proposals: current,
          reason: result.failure,
        }),
      };
    }

    const { layout, remaining } = result.success;

    const proposals = {
      ...current,
      layout: remaining,
      revision: current.revision + 1,
    };

    server = { ...server, layout, proposals };

    return {
      _tag: "Saved",
      value: { layout, message: "Accepted", proposals, revision: 1 },
    };
  };

  const send = (write: PendingWrite) =>
    Match.valueTags(write, {
      Accept: ({ ids }) => {
        const answer = accept(ids);

        if (Predicate.isTagged(answer, "Saved")) {
          tell();
        }

        dispatch({ _tag: "Accepted", answer });
      },
      Layout: ({ write: layout }) => {
        if (!isQueued(session, layout)) {
          return;
        }

        const body = { baseFileRevision: layout.base, layout: layout.layout };

        sent.push(body);

        const answer = putLayout(body);

        if (Predicate.isTagged(answer, "Saved")) {
          tell();
        }

        dispatch({ _tag: "Written", answer, write: layout });
      },
    });

  const settle = () => {
    for (
      let next = waiting.shift();
      next !== undefined;
      next = waiting.shift()
    ) {
      send(next);
    }
  };

  const agentIds = countingIds();

  const propose = (
    proposal: AgentProposal,
    reason: string
  ): string | undefined => {
    const current = proposalsOf(server);

    const base = layoutUnderProposals({
      data: server.data,
      layout: server.layout,
      proposals: current,
    });

    const proposed = Result.flatMap(
      proposeAgentChange({
        base,
        changes: current.layout,
        frozen: frozenLayoutChanges(current),
        newId: () => `agent-${agentIds()}`,
        proposal,
        reason,
      }),
      (after) =>
        Option.match(
          Option.orElse(frozenWriteRefusal({ after, proposals: current }), () =>
            layoutRefusal({
              accepted: base,
              after,
              before: current.layout,
              hops: server.data.hops,
            })
          ),
          {
            onNone: () => Result.succeed(after),
            onSome: (why) => Result.fail(why),
          }
        )
    );

    if (
      Result.isSuccess(proposed) &&
      !sameLayoutChanges(proposed.success, current.layout)
    ) {
      server = {
        ...server,
        proposals: {
          ...current,
          layout: proposed.success,
          revision: current.revision + 1,
        },
      };
      tell();
    }

    return Option.getOrUndefined(Result.getFailure(proposed));
  };

  return {
    dispatch,
    server: {
      propose,
      replaceProposals: (proposals, { mapBroken }) => {
        server = { ...server, proposals };

        if (mapBroken) {
          dispatch({ _tag: "ReceiveProposals", proposals });
        } else {
          tell();
        }
      },
      sent: () => sent,
      state: () => server,
      writeLayout: (layout) => {
        const current = proposalsOf(server);

        server = {
          ...server,
          proposals: { ...current, layout, revision: current.revision + 1 },
        };
        tell();
      },
    },
    settle,
    view: () => pendingView(session),
  };
};

export const idsOf = (changes: ReadonlyArray<LayoutChange>) =>
  Arr.map(changes, ({ id }) => id);
