import {
  describeCause,
  historyEntryOf,
  historyFolder,
  mapError,
  mapWarning,
  parseRevisionFileName,
  problemsFromIssue,
  RevisionFile,
  revisionFileName,
} from "@axonometric/contracts";
import type {
  HistoryEntry,
  KnownIds,
  MapFile,
  MapProblem,
  Revision,
} from "@axonometric/contracts";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Order,
  Result,
  Schema,
} from "effect";

import type { HomePaths } from "./home-paths.ts";

const encodeRevisionFile = Schema.encodeEffect(RevisionFile);

const decodeRevisionFile = Schema.decodeUnknownResult(RevisionFile, {
  errors: "all",
  onExcessProperty: "error",
});

export const encodeRevision = (revision: Revision) =>
  encodeRevisionFile(revision).pipe(Effect.orDie);

export const revisionFileOf = (n: number): MapFile =>
  `${historyFolder}/${revisionFileName(n)}`;

export const revisionsIn = Effect.fnUntraced(function* (paths: HomePaths) {
  const fs = yield* FileSystem.FileSystem;

  const names = yield* fs
    .readDirectory(paths.historyFolder)
    .pipe(
      Effect.catchReason("PlatformError", "NotFound", () =>
        Effect.succeed<ReadonlyArray<string>>([])
      )
    );

  return Arr.sort(
    Arr.flatMap(names, (name) => Option.toArray(parseRevisionFileName(name))),
    Order.Number
  );
});

export const nextRevision = (paths: HomePaths) =>
  revisionsIn(paths).pipe(Effect.map((saved) => (saved.at(-1) ?? 0) + 1));

export const checkHistory = Effect.fnUntraced(function* (
  paths: HomePaths,
  strict: boolean
) {
  const fs = yield* FileSystem.FileSystem;
  const make = strict ? mapError : mapWarning;
  const suffix = strict ? "" : " This revision is ignored until it is fixed.";

  const check = Effect.fnUntraced(function* (n: number) {
    const file = revisionFileOf(n);

    const text = yield* fs
      .readFileString(paths.revisionFile(n))
      .pipe(Effect.result);

    if (Result.isFailure(text)) {
      return [
        make({
          file,
          message: `could not be read: ${describeCause(text.failure)}.${suffix}`,
          path: [],
        }),
      ];
    }

    const decoded = decodeRevisionFile(text.success);

    if (Result.isFailure(decoded)) {
      return Arr.map(
        problemsFromIssue(file, decoded.failure.issue),
        (problem): MapProblem => ({
          ...problem,
          message: `${problem.message}${suffix}`,
          severity: strict ? "error" : "warning",
        })
      );
    }

    return decoded.success.revision === n
      ? []
      : [
          make({
            file,
            message: `is ${decoded.success.revision}, but the file is named for revision ${n}. A revision file's number is the number in its name.${suffix}`,
            path: ["revision"],
          }),
        ];
  });

  const revisions = yield* revisionsIn(paths);
  const found = yield* Effect.forEach(revisions, check, { concurrency: 1 });

  return Arr.flatten(found);
});

export const readRevision = Effect.fnUntraced(function* (
  paths: HomePaths,
  n: number
) {
  const fs = yield* FileSystem.FileSystem;

  const text = yield* fs
    .readFileString(paths.revisionFile(n))
    .pipe(Effect.result);

  if (Result.isFailure(text)) {
    return Option.none<Revision>();
  }

  const decoded = decodeRevisionFile(text.success);

  if (Result.isSuccess(decoded) && decoded.success.revision === n) {
    return Option.some(decoded.success);
  }

  return Option.none<Revision>();
});

export const loadHistory = Effect.fnUntraced(function* (
  paths: HomePaths,
  known: ReadonlyArray<HistoryEntry>
) {
  const saved = yield* revisionsIn(paths);
  const kept = new Map(Arr.map(known, (entry) => [entry.revision, entry]));

  const entries = yield* Effect.forEach(
    saved,
    (n) => {
      const entry = kept.get(n);

      return entry === undefined
        ? Effect.map(readRevision(paths, n), Option.map(historyEntryOf))
        : Effect.succeedSome(entry);
    },
    { concurrency: 1 }
  );

  return Arr.reverse(Arr.flatMap(entries, Option.toArray));
});

export const acceptedIds = Effect.fnUntraced(function* (paths: HomePaths) {
  const saved = yield* revisionsIn(paths);

  const newest = saved.at(-1);

  const found =
    newest === undefined ? undefined : yield* readRevision(paths, newest);

  const data =
    found === undefined || Option.isNone(found) ? undefined : found.value.data;

  const known: KnownIds = {
    flow: new Set(Arr.map(data?.flows ?? [], ({ id }) => id)),
    group: new Set(Arr.map(data?.groups ?? [], ({ id }) => id)),
    hop: new Set(Arr.map(data?.hops ?? [], ({ id }) => id)),
    structure: new Set(Arr.map(data?.structures ?? [], ({ id }) => id)),
  };

  return known;
});
