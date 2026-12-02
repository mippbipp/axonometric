import {
  addItem,
  discardProposal,
  dismissItem,
  editProposal,
  freezeOpen,
  MapFilesUnreadable,
  namesOf,
  proposedMap,
  ProposalRefused,
  proposeChapter,
  proposeFlow,
  proposeGroupWithMembers,
  proposeHop,
  proposeStructure,
  reopenItem,
  reviewPrompt,
} from "@axonometric/contracts";
import type {
  AnswerAdd,
  BatchItem,
  FreezeWrite,
  FreezeAnswer,
  FlowWrite,
  Hop,
  HopWrite,
  Layout,
  ItemWrite,
  Known,
  Mappable,
  MapData,
  ProposedMap,
  NoteAdd,
  ItemEdit,
  Proposals,
  QuestionAdd,
  ReopenWrite,
  ChapterWrite,
  GroupWrite,
  StructureWrite,
  SuggestionAdd,
} from "@axonometric/contracts";
import { Array as Arr, DateTime, Effect, Path, Result } from "effect";

import type { HomePaths } from "./home-paths.ts";
import { withLock } from "./lock.ts";
import { encodeProposals } from "./map-files.ts";
import { loadForWrite } from "./pending-writes.ts";
import { loadReviewMap, structureNames } from "./review-shared.ts";
import { writeAll } from "./write-files.ts";

interface Held {
  readonly data: MapData;
  readonly hops: ReadonlyArray<Hop>;
  readonly layout: Layout;
  readonly now: string;
  readonly proposals: Proposals;
  readonly proposed: ProposedMap<Mappable>;
  readonly structures: ReadonlyMap<string, string>;
}

const writeProposals = Effect.fnUntraced(
  function* <A>({
    baseFileRevision,
    change,
    paths,
    written,
  }: {
    readonly baseFileRevision: number;
    readonly change: (held: Held) => Change<A>;
    readonly paths: HomePaths;
    readonly written: (proposals: Proposals) => Effect.Effect<void>;
  }) {
    const lock = yield* withLock(paths, "serve");

    const map = yield* loadForWrite(
      lock,
      baseFileRevision,
      loadReviewMap(paths, "serve").pipe(
        Effect.catchTag("MapInvalid", ({ problems }) =>
          MapFilesUnreadable.make({ problems })
        )
      )
    );

    const currentTime = yield* DateTime.now;
    const now = DateTime.formatIso(currentTime);

    const state = { data: map.data, layout: map.layout };
    const proposed = proposedMap({ proposals: map.proposals, state });

    const changed = change({
      data: map.data,
      hops: map.data.hops,
      layout: proposedMap({ open: false, proposals: map.proposals, state })
        .state.layout,
      now,
      proposals: map.proposals,
      proposed,
      structures: structureNames(proposed.state.data),
    });

    if (Result.isFailure(changed)) {
      return yield* ProposalRefused.make({
        proposals: map.proposals,
        reason: changed.failure,
      });
    }

    const { answer, proposals } = changed.success;

    yield* writeAll(lock, [
      {
        content: yield* encodeProposals(proposals),
        file: paths.proposalsFile,
      },
    ]);

    yield* written(proposals);

    return answer;
  },
  Effect.scoped,
  Effect.catchTag(
    [
      "PlatformError",
      "LockHeld",
      "SchemaError",
      "BadArgument",
      "OutputExists",
      "PutBackFailed",
    ],
    Effect.die
  )
);

type Told = (proposals: Proposals) => Effect.Effect<void>;

type Change<A> = Result.Result<
  { readonly answer: A; readonly proposals: Proposals },
  string
>;

const answeringWithFile = (
  made: Result.Result<Proposals, string>
): Change<Proposals> =>
  Result.map(made, (proposals) => ({ answer: proposals, proposals }));

const editing =
  <W extends { readonly baseFileRevision: number }>(
    name: string,
    edit: (held: Held, write: W) => Result.Result<Proposals, string>
  ) =>
  (paths: HomePaths, write: W, written: Told) =>
    writeProposals({
      baseFileRevision: write.baseFileRevision,
      change: (held) => answeringWithFile(edit(held, write)),
      paths,
      written,
    }).pipe(Effect.withSpan(name));

// oxlint-disable effecttsgo/missing-pipeable-signature -- these are request handlers called as `(paths, write, written)`, never piped.

const knownIn = ({ data, proposed, structures }: Held): Known => ({
  data,
  hops: proposed.state.data.hops,
  structureIds: new Set(structures.keys()),
});

const adding = <W extends { readonly baseFileRevision: number }>(
  name: string,
  make: (write: Omit<W, "baseFileRevision">) => BatchItem
) =>
  editing<W>(name, (held, { baseFileRevision: _base, ...write }) =>
    addItem({
      item: make(write),
      known: knownIn(held),
      proposals: held.proposals,
    })
  );

export const addNoteWrite = adding<NoteAdd>("addNoteWrite", (note) => ({
  kind: "note",
  ...note,
}));

export const addSuggestionWrite = adding<SuggestionAdd>(
  "addSuggestionWrite",
  (suggestion) => ({ kind: "suggestion", ...suggestion })
);

export const addAnswerWrite = adding<AnswerAdd>("addAnswerWrite", (answer) => ({
  kind: "answer",
  ...answer,
}));

export const addQuestionWrite = adding<QuestionAdd>(
  "addQuestionWrite",
  (raised) => ({ kind: "question", ...raised })
);

export const editItemWrite = editing<ItemEdit>(
  "editItemWrite",
  ({ proposals }, { id, text }) => editProposal({ id, proposals, text })
);

export const discardItemWrite = editing<ItemWrite>(
  "discardItemWrite",
  ({ proposals }, { id }) => discardProposal({ id, proposals })
);

export const setStructureWrite = editing<StructureWrite>(
  "setStructureWrite",
  ({ proposals, proposed }, { change, id }) =>
    proposeStructure({
      change,
      id,
      proposals,
      world: { data: proposed.state.data, layout: proposed.state.layout },
    })
);

const connectionWorld = ({ data, proposals, proposed }: Held) => ({
  base: proposedMap({
    open: false,
    proposals,
    state: { data, layout: proposed.state.layout },
  }).state.data,
  data: proposed.state.data,
});

export const setHopWrite = editing<HopWrite>(
  "setHopWrite",
  (held, { change, id }) =>
    proposeHop({
      change,
      id,
      proposals: held.proposals,
      world: connectionWorld(held),
    })
);

export const setFlowWrite = editing<FlowWrite>(
  "setFlowWrite",
  (held, { change, id }) =>
    proposeFlow({
      change,
      id,
      proposals: held.proposals,
      world: connectionWorld(held),
    })
);

export const setGroupWrite = editing<GroupWrite>(
  "setGroupWrite",
  (held, { change, id, members }) =>
    proposeGroupWithMembers({
      change,
      id,
      members: members ?? [],
      proposals: held.proposals,
      structures: {
        data: held.proposed.state.data,
        layout: held.proposed.state.layout,
      },
      world: connectionWorld(held),
    })
);

export const setChapterWrite = editing<ChapterWrite>(
  "setChapterWrite",
  ({ data, proposals, proposed }, { change, id }) =>
    proposeChapter({
      change,
      id,
      proposals,
      world: { data, proposed: proposed.state.data },
    })
);

export const dismissWrite = editing<ItemWrite>(
  "dismissWrite",
  ({ proposals }, { id }) => dismissItem({ id, proposals })
);

export const reopenWrite = editing<ReopenWrite>(
  "reopenWrite",
  ({ data, hops, layout, proposals, structures }, { id, newId, text }) =>
    reopenItem({
      data,
      hops,
      id,
      known: new Set(structures.keys()),
      layout,
      newId,
      proposals,
      text,
    })
);

export const freezeWrite = Effect.fn("freezeWrite")(function* (
  paths: HomePaths,
  write: FreezeWrite,
  written: Told
) {
  const path = yield* Path.Path;
  const absolute = path.resolve(paths.home);

  return yield* writeProposals<FreezeAnswer>({
    baseFileRevision: write.baseFileRevision,
    change: ({ data, now, proposals, proposed }) =>
      Result.map(
        freezeOpen({
          at: now,
          known: {
            flow: Arr.map(data.flows, ({ id }) => id),
            group: Arr.map(data.groups, ({ id }) => id),
            hop: Arr.map(data.hops, ({ id }) => id),
            structure: Arr.map(data.structures, ({ id }) => id),
          },
          proposals,
        }),
        (frozen) => ({
          answer: {
            batch: frozen.batch,
            home: absolute,
            prompt: reviewPrompt({
              batch: frozen.batch,
              home: absolute,
              names: namesOf({ accepted: data, shown: proposed.state.data }),
            }),
            proposals: frozen.proposals,
          },
          proposals: frozen.proposals,
        })
      ),
    paths,
    written,
  });
});
