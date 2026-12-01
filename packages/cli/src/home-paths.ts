import { historyFolder, revisionFileName } from "@axonometric/contracts";
import type { MapFile } from "@axonometric/contracts";
import { Array as Arr, Effect, Path, String as Str } from "effect";

export const mapFileNames = {
  data: "data.mjs",
  layout: "layout.json",
  proposals: "proposals.json",
} as const satisfies Record<string, MapFile>;

export const stateFolderName = ".axonometric";

export interface HomePaths {
  readonly dataFile: string;
  readonly gitignoreFile: string;
  readonly historyFolder: string;
  readonly home: string;
  readonly homeFromOutput: string;
  readonly layoutFile: string;
  readonly lockFile: string;
  readonly output: string;
  readonly pageFile: string;
  readonly proposalsFile: string;
  readonly revisionFile: (n: number) => string;
  readonly serverStateFile: string;
  readonly stateFolder: string;
  readonly system: string;
  readonly systemMdFile: string;
}

export type PathParts = Pick<
  Path.Path,
  "basename" | "dirname" | "join" | "relative" | "sep"
>;

// oxlint-disable effecttsgo/missing-pipeable-signature -- callers pass a path object and a home folder together, and nothing pipes a home folder into a path object.
export const makeHomePaths = (path: PathParts, home: string): HomePaths => {
  const output = path.dirname(home);
  const system = path.basename(output);
  const stateFolder = path.join(home, stateFolderName);
  const history = path.join(home, historyFolder);

  return {
    dataFile: path.join(home, mapFileNames.data),
    gitignoreFile: path.join(stateFolder, ".gitignore"),
    historyFolder: history,
    home,
    homeFromOutput: path.relative(output, home),
    layoutFile: path.join(home, mapFileNames.layout),
    lockFile: path.join(stateFolder, "lock"),
    output,
    pageFile: path.join(output, `${system}.html`),
    proposalsFile: path.join(home, mapFileNames.proposals),
    revisionFile: (n) => path.join(history, revisionFileName(n)),
    serverStateFile: path.join(stateFolder, "server.json"),
    stateFolder,
    system,
    systemMdFile: path.join(output, "SYSTEM.md"),
  };
};
// oxlint-enable effecttsgo/missing-pipeable-signature

export const homePaths = (home: string) =>
  Path.Path.use((path) => Effect.succeed(makeHomePaths(path, home)));

// oxlint-disable effecttsgo/missing-pipeable-signature -- callers have the path object and the file in hand, and nothing pipes a file name into a path object.
export const posixPath = (path: Pick<Path.Path, "sep">, file: string) =>
  Arr.join(Str.split(file, path.sep), "/");
// oxlint-enable effecttsgo/missing-pipeable-signature
