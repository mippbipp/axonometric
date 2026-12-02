import {
  acceptanceMessage,
  acceptRefusal,
  hopLabelOf,
  layoutUnderProposals,
  acceptLayoutChanges,
  LayoutChangeRefused,
  MapFilesUnreadable,
  placeStructures,
} from "@axonometric/contracts";
import type {
  Accepted,
  AcceptWrite,
  HistoryList,
  LayoutChange,
  MapState,
  Proposals,
  Revision,
} from "@axonometric/contracts";
import {
  Array as Arr,
  DateTime,
  Effect,
  Option,
  Result,
  String as Str,
} from "effect";

import { siteOutputs } from "./build.ts";
import { encodeRevision, loadHistory, nextRevision } from "./history.ts";
import type { HomePaths } from "./home-paths.ts";
import { withLock } from "./lock.ts";
import { encodeLayout, encodeProposals, loadMap } from "./map-files.ts";
import { loadForWrite } from "./pending-writes.ts";
import { writeAll } from "./write-files.ts";

export interface AcceptedState {
  readonly accepted: ReadonlyArray<LayoutChange>;
  readonly history: HistoryList;
  readonly proposals: Proposals;
  readonly state: MapState;
}

export const acceptPendingLayout = Effect.fn("acceptPendingLayout")(function* (
  paths: HomePaths,
  write: AcceptWrite,
  written: (held: AcceptedState) => Effect.Effect<void>
) {
  const lock = yield* withLock(paths, "serve");

  const map = yield* loadForWrite(
    lock,
    write.baseFileRevision,
    loadMap({
      arrange: (data, saved) => placeStructures(data, saved).layout,
      command: "accept",
      paths,
      strictProposals: true,
    }).pipe(
      Effect.catchTag("MapInvalid", ({ problems }) =>
        MapFilesUnreadable.make({ problems })
      )
    )
  );

  const current = map.proposals;

  const waiting = acceptRefusal({
    hops: map.data.hops,
    ids: write.changeIds,
    layout: layoutUnderProposals({
      data: map.data,
      layout: map.layout,
      proposals: current,
    }),
    proposals: current,
  });

  if (Option.isSome(waiting)) {
    return yield* LayoutChangeRefused.make({
      proposals: current,
      reason: waiting.value,
    });
  }

  const result = acceptLayoutChanges({
    hops: map.data.hops,
    ids: write.changeIds,
    layout: map.layout,
    pending: current.layout,
  });

  if (Result.isFailure(result)) {
    return yield* LayoutChangeRefused.make({
      proposals: current,
      reason: result.failure,
    });
  }

  const { accepted, dropped, layout, remaining } = result.success;

  const structureNames = new Map(
    Arr.map(map.data.structures, ({ id, name }) => [id, name])
  );

  const given = Str.trim(write.message ?? "");

  const message =
    given === ""
      ? acceptanceMessage(accepted, (id) => structureNames.get(id) ?? id, {
          dropped,
          hopNameOf: hopLabelOf(map.data.hops),
        })
      : given;

  const number = yield* nextRevision(paths);
  const revisionFile = paths.revisionFile(number);

  const now = yield* DateTime.now;
  const savedAt = DateTime.formatIso(now);

  const revision: Revision = {
    accepted: Arr.map(accepted, (change) => ({
      change,
      id: change.id,
      kind: "layout",
    })),
    data: map.data,
    format: 1,
    layout,
    message,
    rejected: [],
    revision: number,
    savedAt,
  };

  const proposals: Proposals = {
    ...current,
    layout: remaining,
    revision: current.revision + 1,
  };

  const state: MapState = {
    data: map.data,
    layout,
    sourceLinks: map.sourceLinks,
    system: paths.system,
  };

  const site = yield* siteOutputs(state, paths);

  yield* writeAll(lock, [
    {
      content: yield* encodeRevision(revision),
      exclusive: true,
      file: revisionFile,
    },
    {
      content: yield* encodeLayout(layout),
      file: paths.layoutFile,
    },
    {
      content: yield* encodeProposals(proposals),
      file: paths.proposalsFile,
    },
    ...site,
  ]);

  yield* written({
    accepted,
    history: yield* loadHistory(paths, []),
    proposals,
    state,
  });

  return {
    layout,
    message,
    proposals,
    revision: number,
  } satisfies Accepted;
}, Effect.scoped);
