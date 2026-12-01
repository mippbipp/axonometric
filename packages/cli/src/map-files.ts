import { pathToFileURL } from "node:url";

import {
  checkMap,
  checkConnectionProposals,
  checkOpenItems,
  checkProposals,
  describeCause,
  emptyProposals,
  layoutAfterChanges,
  formatCount,
  formatProblem,
  LayoutFile,
  linkTargets,
  MapData,
  mapError,
  MapProblem,
  problemsFromIssue,
  ProposalsFile,
  sourceKey,
  splitProblems,
} from "@axonometric/contracts";
import type { Layout, MapFile, Proposals } from "@axonometric/contracts";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Random,
  Record as Rec,
  Result,
  Schema,
} from "effect";
import { CliError } from "effect/cli";

import { Git } from "./git.ts";
import type { NoRepo, Repo } from "./git.ts";
import { checkHistory } from "./history.ts";
import { mapFileNames } from "./home-paths.ts";
import type { HomePaths } from "./home-paths.ts";

export class MapInvalid extends Schema.TaggedError<
  MapInvalid,
  { readonly brand: unique symbol }
>()("MapInvalid", {
  command: Schema.String,
  home: Schema.String,
  problems: Schema.Array(MapProblem),
}) {
  public override get [CliError.userMessage]() {
    const { errors } = splitProblems(this.problems);

    return Arr.join(
      [
        `The map in ${this.home} has ${formatCount(errors.length, "error")}. ${this.command} wrote nothing.`,
        ...Arr.map(this.problems, (problem) => `  ${formatProblem(problem)}`),
      ],
      "\n"
    );
  }
}

const parseOptions = { errors: "all", onExcessProperty: "error" } as const;

const decodeData = Schema.decodeUnknownResult(MapData, parseOptions);

const decodeLayout = Schema.decodeUnknownResult(LayoutFile, parseOptions);

const decodeProposals = Schema.decodeUnknownResult(ProposalsFile, parseOptions);

const fileProblem = (file: MapFile, message: string) =>
  mapError({ file, message, path: [] });

type Loaded<A> = Result.Result<A, ReadonlyArray<MapProblem>>;

const encodeLayoutFile = Schema.encodeEffect(LayoutFile);

export const encodeLayout = (layout: Layout) =>
  encodeLayoutFile(layout).pipe(Effect.orDie);

const encodeProposalsFile = Schema.encodeEffect(ProposalsFile);

export const encodeProposals = (proposals: Proposals) =>
  encodeProposalsFile(proposals).pipe(Effect.orDie);

const findFile = Effect.fnUntraced(function* (
  file: string,
  name: MapFile,
  fix: string
) {
  const fs = yield* FileSystem.FileSystem;
  const exists = yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false));

  return exists
    ? Result.succeed(file)
    : Result.fail([fileProblem(name, `not found. ${fix}`)]);
});

/**
 * Imports `data.mjs` and validates its default export. The URL carries a
 * random query, so a process that imports the same map twice, such as the
 * server, gets the file's current contents.
 */
const loadData = Effect.fnUntraced(function* (
  paths: HomePaths
): Effect.fn.Return<Loaded<MapData>, never, FileSystem.FileSystem> {
  const found = yield* findFile(
    paths.dataFile,
    mapFileNames.data,
    "Write the map's meaning there as an ES module with a default export."
  );

  if (Result.isFailure(found)) {
    return Result.fail(found.failure);
  }

  const cacheKey = yield* Random.nextInt;
  const url = `${pathToFileURL(found.success).href}?load=${cacheKey}`;

  const module = yield* Effect.tryPromise({
    catch: (cause) =>
      fileProblem(
        mapFileNames.data,
        `could not be imported: ${describeCause(cause)}. Fix the module so Node can import it.`
      ),
    try: (): Promise<{ readonly default?: unknown }> => import(url),
  }).pipe(Effect.result);

  if (Result.isFailure(module)) {
    return Result.fail([module.failure]);
  }

  if (!("default" in module.success)) {
    return Result.fail([
      fileProblem(
        mapFileNames.data,
        "has no default export. Add export default { format: 1, revision: 0, overview, groups, structures, hops, flows, chapters }."
      ),
    ]);
  }

  return Result.mapError(decodeData(module.success.default), (failure) =>
    problemsFromIssue(mapFileNames.data, failure.issue)
  );
});

export const emptyLayout: Layout = { format: 1, revision: 0, structures: {} };

interface JsonFile<A> {
  readonly decode: (text: string) => Result.Result<A, Schema.SchemaError>;
  readonly missing: A;
  readonly name: MapFile;
}

const loadJson = Effect.fnUntraced(function* <A>(
  file: string,
  { decode, missing, name }: JsonFile<A>
): Effect.fn.Return<Loaded<A>, never, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const exists = yield* fs.exists(file).pipe(Effect.orElseSucceed(() => false));

  if (!exists) {
    return Result.succeed(missing);
  }

  const text = yield* fs.readFileString(file).pipe(Effect.result);

  if (Result.isFailure(text)) {
    return Result.fail([
      fileProblem(name, `could not be read: ${text.failure.message}`),
    ]);
  }

  return Result.mapError(decode(text.success), (failure) =>
    problemsFromIssue(name, failure.issue)
  );
});

export const loadLayout = (paths: HomePaths) =>
  loadJson(paths.layoutFile, {
    decode: decodeLayout,
    missing: emptyLayout,
    name: mapFileNames.layout,
  });

export const loadProposals = (paths: HomePaths) =>
  loadJson(paths.proposalsFile, {
    decode: decodeProposals,
    missing: emptyProposals,
    name: mapFileNames.proposals,
  });

/**
 * Which of the map's relative links resolve to a file next to SYSTEM.md.
 * `URL` resolves each link against `output` and drops its `#fragment`.
 */
const existingLinks = Effect.fnUntraced(function* (
  output: string,
  data: MapData
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const base = yield* path.toFileUrl(path.join(output, path.sep));

  const found = yield* Effect.filter(linkTargets(data), (link) =>
    path.fromFileUrl(new URL(link, base)).pipe(
      Effect.flatMap((file) => fs.exists(file)),
      Effect.orElseSucceed(() => false)
    )
  );

  return new Set(found);
});

const skipReasons = {
  "git-missing": "git isn't installed",
  "not-a-repo": "the home folder isn't in a git repo",
} as const satisfies Record<NoRepo, string>;

interface SourceContext {
  readonly repo: Option.Option<Repo>;
  readonly skipped: Option.Option<string>;
}

const noSources: SourceContext = {
  repo: Option.none(),
  skipped: Option.none(),
};

const sourceContext = Effect.fnUntraced(function* (
  paths: HomePaths,
  data: MapData
) {
  const listed = Arr.some(
    data.structures,
    (structure) => (structure.sources?.length ?? 0) > 0
  );

  if (!listed) {
    return noSources;
  }

  const git = yield* Git;
  const repo = yield* git.repoOf(paths.home);

  return Result.match(repo, {
    onFailure: (reason): SourceContext => ({
      repo: Option.none(),
      skipped: Option.some(
        `Skipped the source checks: ${skipReasons[reason]}.`
      ),
    }),
    onSuccess: (found): SourceContext => ({
      repo: Option.some(found),
      skipped: Option.none(),
    }),
  });
});

const linksOf = (data: MapData, repo: Option.Option<Repo>) =>
  Option.match(repo, {
    onNone: () => ({}),
    onSome: ({ linkOf }) =>
      Rec.fromEntries(
        Arr.flatMap(data.structures, (structure) =>
          Arr.flatMap(structure.sources ?? [], (source) =>
            Option.match(linkOf(source), {
              onNone: () => [],
              onSome: (url) => [[sourceKey(source), url] as const],
            })
          )
        )
      ),
  });

export interface LoadedMap {
  readonly data: MapData;
  readonly layout: Layout;
  readonly proposals: Proposals;
  readonly saved: Layout;
  readonly sourceLinks: Readonly<Record<string, string>>;
}

export interface InspectedMap {
  readonly map: Option.Option<LoadedMap>;
  readonly problems: ReadonlyArray<MapProblem>;
  readonly sourcesSkipped: Option.Option<string>;
}

export type Arrange = (data: MapData, saved: Layout) => Layout;

export interface InspectOptions {
  readonly arrange?: Arrange | undefined;
  readonly drawingWarnings?: boolean | undefined;
  readonly proposed?: boolean | undefined;
  readonly strictHistory?: boolean | undefined;
  readonly strictProposals?: boolean | undefined;
}

const asWarning = (problem: MapProblem): MapProblem => ({
  ...problem,
  message: `${problem.message} Pending changes are ignored until this is fixed.`,
  severity: "warning",
});

export const inspectMap = Effect.fnUntraced(function* (
  paths: HomePaths,
  options: InspectOptions = {}
) {
  const arrange = options.arrange ?? ((_data, saved: Layout) => saved);

  const [data, saved, loadedProposals] = yield* Effect.all(
    [loadData(paths), loadLayout(paths), loadProposals(paths)],
    { concurrency: 1 }
  );

  const history = yield* checkHistory(paths, options.strictHistory === true);

  const noProblems: ReadonlyArray<MapProblem> = [];

  const proposals = Result.match(loadedProposals, {
    onFailure: (failure) => ({
      found: emptyProposals,
      problems:
        options.strictProposals === true
          ? failure
          : Arr.map(failure, asWarning),
    }),
    onSuccess: (found) => ({ found, problems: noProblems }),
  });

  if (Result.isSuccess(data) && Result.isSuccess(saved)) {
    const links = yield* existingLinks(paths.output, data.success);
    const arranged = arrange(data.success, saved.success);

    const layout =
      options.proposed === true
        ? layoutAfterChanges({
            changes: proposals.found.layout,
            hops: data.success.hops,
            layout: arranged,
          })
        : arranged;
    const sources = yield* sourceContext(paths, data.success);

    const sourceFacts = Option.isSome(sources.repo)
      ? yield* sources.repo.value.factsOf(data.success)
      : undefined;

    const problems = [
      ...checkMap(
        { data: data.success, layout },
        {
          drawingWarnings: options.drawingWarnings,
          linkExists: (target) => links.has(target),
          sourceFacts,
        }
      ),
      ...proposals.problems,
      ...checkProposals(data.success, arranged, proposals.found),
      ...checkOpenItems(data.success, proposals.found),
      ...checkConnectionProposals(data.success, proposals.found),
      ...history,
    ];

    return {
      map: Option.some({
        data: data.success,
        layout,
        proposals: proposals.found,
        saved: saved.success,
        sourceLinks: linksOf(data.success, sources.repo),
      }),
      problems,
      sourcesSkipped: sources.skipped,
    } satisfies InspectedMap;
  }

  return {
    map: Option.none(),
    problems: [
      ...(Result.isFailure(data) ? data.failure : []),
      ...(Result.isFailure(saved) ? saved.failure : []),
      ...proposals.problems,
      ...history,
    ],
    sourcesSkipped: Option.none(),
  } satisfies InspectedMap;
});

export interface LoadRequest {
  readonly arrange?: Arrange;
  readonly command: string;
  readonly drawingWarnings?: boolean;
  readonly paths: HomePaths;
  readonly proposed?: boolean;
  readonly strictHistory?: boolean;
  readonly strictProposals?: boolean;
}

export const loadMap = Effect.fnUntraced(function* ({
  arrange,
  command,
  drawingWarnings,
  paths,
  proposed,
  strictHistory,
  strictProposals,
}: LoadRequest) {
  const { map, problems, sourcesSkipped } = yield* inspectMap(paths, {
    arrange,
    drawingWarnings,
    proposed,
    strictHistory,
    strictProposals,
  });

  if (splitProblems(problems).errors.length > 0 || Option.isNone(map)) {
    return yield* MapInvalid.make({ command, home: paths.home, problems });
  }

  return { ...map.value, sourcesSkipped, warnings: problems };
});
