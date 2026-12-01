import {
  normalSourcePath,
  SourceFact,
  sourceKey,
} from "@axonometric/contracts";
import type { MapData, Source, SourceFacts } from "@axonometric/contracts";
import {
  Array as Arr,
  Context,
  Effect,
  Layer,
  Option,
  Path,
  Result,
  Stream,
  String as Str,
} from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

export type NoRepo = "git-missing" | "not-a-repo";

export interface Repo {
  readonly factsOf: (data: MapData) => Effect.Effect<SourceFacts>;
  readonly linkOf: (source: Source) => Option.Option<string>;
  readonly root: string;
}

const githubRemote = [
  /^https:\/\/github\.com\/(?<owner>[\w.-]+)\/(?<repo>[\w.-]+?)(?:\.git)?\/?$/u,
  /^git@github\.com:(?<owner>[\w.-]+)\/(?<repo>[\w.-]+?)(?:\.git)?$/u,
  /^ssh:\/\/git@github\.com\/(?<owner>[\w.-]+)\/(?<repo>[\w.-]+?)(?:\.git)?\/?$/u,
];

const githubBlobBase = (remote: string): Option.Option<string> =>
  Arr.findFirst(githubRemote, (pattern) => {
    const match = pattern.exec(Str.trim(remote));

    const owner = match?.groups?.owner;
    const repo = match?.groups?.repo;

    return owner === undefined || repo === undefined
      ? Option.none()
      : Option.some(`https://github.com/${owner}/${repo}/blob`);
  });

const encodePath = (path: string) =>
  Arr.join(Arr.map(Str.split(path, "/"), encodeURIComponent), "/");

const command = (cwd: string, args: ReadonlyArray<string>) =>
  ChildProcess.make("git", ["--literal-pathspecs", ...args], {
    cwd,
    stderr: "ignore",
    stdin: "ignore",
  });

export class Git extends Context.Service<
  Git,
  {
    readonly repoOf: (
      folder: string
    ) => Effect.Effect<Result.Result<Repo, NoRepo>>;
  }
>()("axonometric/git") {
  public static readonly layer = Layer.effect(
    Git,
    Effect.gen(function* () {
      const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
      const path = yield* Path.Path;

      const succeeds = (cwd: string, args: ReadonlyArray<string>) =>
        spawner.exitCode(command(cwd, args)).pipe(
          Effect.map((code) => code === 0),
          Effect.orElseSucceed(() => false)
        );

      const output = Effect.fnUntraced(function* (
        cwd: string,
        args: ReadonlyArray<string>
      ) {
        const handle = yield* spawner.spawn(command(cwd, args));

        const [text, code] = yield* Effect.all(
          [Stream.mkString(Stream.decodeText(handle.stdout)), handle.exitCode],
          { concurrency: 2 }
        );

        return code === 0 ? Option.some(Str.trim(text)) : Option.none();
      }, Effect.scoped);

      /**
       * Whether `file` is a file git tracks at `ref`. A folder is a tree,
       * not a blob, and an untracked file has no object at all.
       */
      const isFileAt = (root: string, ref: string, file: string) =>
        output(root, ["cat-file", "-t", `${ref}:${file}`]).pipe(
          Effect.map(Option.contains("blob")),
          Effect.orElseSucceed(() => false)
        );

      const factOf = Effect.fnUntraced(function* (
        root: string,
        source: Source
      ) {
        const file = normalSourcePath(source.path);

        if (source.commit === undefined) {
          return SourceFact.cases.Unpinned.make({
            atHead: yield* isFileAt(root, "HEAD", file),
          });
        }

        const { commit } = source;

        const known = yield* succeeds(root, [
          "cat-file",
          "-e",
          `${commit}^{commit}`,
        ]);

        if (!known) {
          return SourceFact.cases.UnknownCommit.make({ commit });
        }

        const [atCommit, atHead] = yield* Effect.all(
          [isFileAt(root, commit, file), isFileAt(root, "HEAD", file)],
          { concurrency: 2 }
        );

        const changed =
          atCommit && atHead
            ? !(yield* succeeds(root, [
                "diff",
                "--quiet",
                commit,
                "HEAD",
                "--",
                file,
              ]))
            : false;

        return SourceFact.cases.Pinned.make({
          atCommit,
          atHead,
          changed,
          commit,
        });
      });

      const repoOf = Effect.fn("Git.repoOf")(function* (folder: string) {
        const top = yield* output(folder, [
          "rev-parse",
          "--show-toplevel",
        ]).pipe(Effect.result);

        if (Result.isFailure(top)) {
          return Result.fail<NoRepo>("git-missing");
        }

        if (Option.isNone(top.success)) {
          return Result.fail<NoRepo>("not-a-repo");
        }

        const root = path.resolve(top.success.value);

        const remote = yield* output(root, [
          "config",
          "--get",
          "remote.origin.url",
        ]).pipe(Effect.orElseSucceed(Option.none));

        const branch = yield* output(root, [
          "symbolic-ref",
          "--quiet",
          "--short",
          "HEAD",
        ]).pipe(Effect.orElseSucceed(Option.none));

        // A detached HEAD has no branch, so links follow the HEAD commit.
        const head = Option.isSome(branch)
          ? branch
          : yield* output(root, ["rev-parse", "HEAD"]).pipe(
              Effect.orElseSucceed(Option.none)
            );

        const base = Option.flatMap(remote, githubBlobBase);

        const linkOf = (source: Source) =>
          Option.flatMap(base, (prefix) =>
            Option.map(
              Option.orElse(Option.fromUndefinedOr(source.commit), () => head),
              (ref) =>
                `${prefix}/${encodePath(ref)}/${encodePath(normalSourcePath(source.path))}`
            )
          );

        const factsOf = Effect.fnUntraced(function* (data: MapData) {
          const listed: ReadonlyArray<Source> = Arr.flatMap(
            data.structures,
            (structure) => structure.sources ?? []
          );

          const sources = Arr.dedupeWith(
            listed,
            (a, b) => sourceKey(a) === sourceKey(b)
          );

          const facts = yield* Effect.forEach(
            sources,
            (source) =>
              Effect.map(
                factOf(root, source),
                (fact) => [sourceKey(source), fact] as const
              ),
            { concurrency: 8 }
          );

          const byKey = new Map(facts);

          return (source: Source): SourceFact => {
            const fact = byKey.get(sourceKey(source));

            if (fact === undefined) {
              throw new Error(
                `No git facts for source "${source.path}". factsOf only answers for the map it was given.`
              );
            }

            return fact;
          };
        });

        return Result.succeed<Repo>({ factsOf, linkOf, root });
      });

      return Git.of({ repoOf });
    })
  );
}
