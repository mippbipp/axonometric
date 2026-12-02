import {
  commitBatch,
  commitMessage,
  Layout,
  maxMessageLength,
} from "@axonometric/contracts";
import type {
  Batch,
  MapState,
  Proposals,
  Revision,
} from "@axonometric/contracts";
import {
  Array as Arr,
  DateTime,
  Effect,
  Option,
  Record as Rec,
  Result,
  Schema,
  String as Str,
} from "effect";

import { siteOutputs } from "./build.ts";
import { encodeRevision, nextRevision } from "./history.ts";
import type { HomePaths } from "./home-paths.ts";
import { withLock } from "./lock.ts";
import { encodeLayout, encodeProposals } from "./map-files.ts";
import { loadReviewMap, ReviewRefused } from "./review-shared.ts";
import { writeAll } from "./write-files.ts";

const sameLayout = Schema.toEquivalence(Layout);

export interface Committed {
  readonly accepted: number;
  readonly batch: Batch;
  readonly changed: number;
  readonly message: string;
  readonly proposals: Proposals;
  readonly rejected: number;
  readonly revision: number;
}

export const commitOldestBatch = Effect.fn("commitOldestBatch")(function* (
  paths: HomePaths,
  given: Option.Option<string>
) {
  const tooLong = Option.filter(
    Option.map(given, Str.trim),
    (message) => message.length > maxMessageLength
  );

  if (Option.isSome(tooLong)) {
    return yield* ReviewRefused.make({
      command: "commit",
      reason: `The message is ${tooLong.value.length} characters, over the limit of ${maxMessageLength}. Say it shorter.`,
    });
  }

  const lock = yield* withLock(paths, "commit");

  const map = yield* loadReviewMap(paths, "commit");

  const number = yield* nextRevision(paths);
  const currentTime = yield* DateTime.now;
  const at = DateTime.formatIso(currentTime);

  const committing = commitBatch({
    at,
    data: map.data,
    hops: map.data.hops,
    layout: map.layout,
    proposals: map.proposals,
    revision: number,
    saved: map.saved,
  });

  if (Result.isFailure(committing)) {
    return yield* ReviewRefused.make({
      command: "commit",
      reason: committing.failure,
    });
  }

  const { accepted, batch, proposals, rejected } = committing.success;
  const verdicts = Rec.values(batch.verdicts);

  const text = Option.match(
    Option.filter(given, (m) => Str.trim(m) !== ""),
    {
      onNone: () => commitMessage(batch),
      onSome: Str.trim,
    }
  );

  const changedLayout = !sameLayout(committing.success.layout, map.saved);

  const layout: Layout = changedLayout
    ? {
        ...committing.success.layout,
        revision: Math.max(
          committing.success.layout.revision,
          map.saved.revision + 1
        ),
      }
    : map.saved;

  const revision: Revision = {
    accepted,
    data: map.data,
    format: 1,
    layout,
    message: text,
    rejected,
    revision: number,
    savedAt: at,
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
      file: paths.revisionFile(number),
    },
    ...(changedLayout
      ? [
          {
            content: yield* encodeLayout(layout),
            file: paths.layoutFile,
          },
        ]
      : []),
    {
      content: yield* encodeProposals(proposals),
      file: paths.proposalsFile,
    },
    ...site,
  ]);

  const count = (kind: string) =>
    Arr.filter(verdicts, ({ verdict }) => verdict === kind).length;

  return {
    accepted: count("accepted"),
    batch,
    changed: count("changed"),
    message: text,
    proposals,
    rejected: count("rejected"),
    revision: number,
  } satisfies Committed;
}, Effect.scoped);
