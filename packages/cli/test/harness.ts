// oxlint-disable-next-line effecttsgo/node-builtin-import -- the path helpers below are plain functions that tests call in object keys and module-level constants, outside any Effect, so they need a path object that needs no layer to build
import platformPath from "node:path";

import {
  emptyProposals,
  MapState,
  ProposalsFile,
} from "@axonometric/contracts";
import type { Proposals } from "@axonometric/contracts";
import { NodeServices } from "@effect/platform-node";
import { assert } from "@effect/vitest";
import {
  Array as Arr,
  Cause,
  Console,
  Deferred,
  Effect,
  Exit,
  Fiber,
  FileSystem,
  Layer,
  Option,
  Path,
  Record as Rec,
  Runtime,
  Schema,
  Stdio,
  String as Str,
} from "effect";
import { TerminalCapabilities } from "effect/cli";

import { run } from "../src/cli.ts";
import { makeHomePaths, mapFileNames, posixPath } from "../src/home-paths.ts";
import { openPage, openUrl } from "./browser.ts";
import { fullMap } from "./fixtures.ts";

export type HomeFiles = Readonly<Partial<Record<string, string>>>;

export interface CliResult {
  readonly exitCode: number;
  readonly files: HomeFiles;
  readonly stderr: string;
  readonly stdout: string;
}

const plainTerminal: TerminalCapabilities.TerminalCapabilities = {
  canAnimate: false,
  canColor: false,
  canPrompt: false,
};

const formatLine = (args: ReadonlyArray<unknown>) =>
  `${Arr.join(Arr.map(args, String), " ")}\n`;

const captureConsole = (onStdout?: (line: string) => void) => {
  const output = { stderr: "", stdout: "" };

  const console: Console.Console = {
    ...globalThis.console,
    error: (...args: ReadonlyArray<unknown>) => {
      output.stderr += formatLine(args);
    },
    log: (...args: ReadonlyArray<unknown>) => {
      const line = formatLine(args);

      output.stdout += line;
      onStdout?.(line);
    },
  };

  return { console, output };
};

const readFiles = Effect.fnUntraced(function* (home: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const files: Partial<Record<string, string>> = {};
  const entries = yield* fs.readDirectory(home, { recursive: true });

  for (const entry of entries) {
    const absolute = path.join(home, entry);

    const content = yield* fs.stat(absolute).pipe(
      Effect.flatMap((info) =>
        info.type === "File"
          ? Effect.asSome(fs.readFileString(absolute))
          : Effect.succeedNone
      ),
      Effect.catchReason("PlatformError", "NotFound", () => Effect.succeedNone)
    );

    if (Option.isSome(content)) {
      files[posixPath(path, entry)] = content.value;
    }
  }

  return files;
});

export const readHome = (home: string) =>
  readFiles(home).pipe(Effect.provide(NodeServices.layer));

export const readIn = Effect.fnUntraced(function* (root: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  return yield* fs.readFileString(path.join(root, file));
}, Effect.provide(NodeServices.layer));

export const makeHome = Effect.fnUntraced(function* (files: HomeFiles) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const temporary = yield* fs.makeTempDirectoryScoped({
    prefix: "axonometric-",
  });
  const home = yield* fs.realPath(temporary);

  for (const [name, content = ""] of Rec.toEntries(files)) {
    const absolute = path.join(home, ...Str.split(name, "/"));

    yield* fs.makeDirectory(path.dirname(absolute), { recursive: true });
    yield* fs.writeFileString(absolute, content);
  }

  return home;
}, Effect.provide(NodeServices.layer));

const runCaptured = (
  args: ReadonlyArray<string>,
  onStdout?: (line: string) => void
) => {
  const { console, output } = captureConsole(onStdout);
  const stdio = Stdio.layerTest({ args: Effect.succeed(args) });

  const exit = run(args).pipe(
    Effect.provideService(Console.Console, console),
    Effect.provideService(
      TerminalCapabilities.TerminalCapabilities,
      plainTerminal
    ),
    Effect.provide(Layer.merge(stdio, NodeServices.layer)),
    Effect.exit
  );

  return { exit, output };
};

const exitCodeOf = (exit: Exit.Exit<unknown, unknown>) => {
  let exitCode = 0;

  Runtime.defaultTeardown(exit, (code) => {
    exitCode = code;
  });

  return exitCode;
};

export const runCli = Effect.fnUntraced(function* (
  home: string,
  args: ReadonlyArray<string>
) {
  const { exit, output } = runCaptured(args);
  const exitResult = yield* exit;
  const exitCode = exitCodeOf(exitResult);
  const files = yield* readFiles(home);

  return {
    exitCode,
    files,
    stderr: output.stderr,
    stdout: output.stdout,
  } satisfies CliResult;
}, Effect.provide(NodeServices.layer));

export interface RunningServe {
  readonly output: { readonly stderr: string; readonly stdout: string };
  readonly stop: Effect.Effect<void>;
  readonly url: string;
}

const servingLine = /^Serving .* at (?<url>\S+)\. Press Ctrl-C to stop\.$/mu;

export const startServe = Effect.fnUntraced(function* (
  home: string,
  args: ReadonlyArray<string>
) {
  const ready = yield* Deferred.make<string>();

  const { exit, output } = runCaptured(["serve", home, ...args], () => {
    const url = servingLine.exec(output.stdout)?.groups?.url;

    if (url !== undefined) {
      Deferred.doneUnsafe(ready, Effect.succeed(url));
    }
  });

  const fiber = yield* Effect.forkScoped(exit);

  const url = yield* Effect.raceFirst(
    Deferred.await(ready),
    Fiber.join(fiber).pipe(
      Effect.flatMap((ended) =>
        Effect.die(
          new Error(
            `serve exited before it printed its URL, with exit code ${exitCodeOf(ended)}.\nstdout:\n${output.stdout}\nstderr:\n${output.stderr}\nexit:\n${Exit.isFailure(ended) ? Cause.pretty(ended.cause) : "success"}`
          )
        )
      )
    )
  );

  return {
    output,
    stop: Fiber.interrupt(fiber),
    url,
  } satisfies RunningServe;
});

export const homeAt = (home: string) => makeHomePaths(platformPath, home);

export const mapIn = (root: string, system: string) =>
  homeAt(platformPath.join(root, system, "map"));

export const posixHomeAt = (home: string) =>
  makeHomePaths(platformPath.posix, home);

export const mapKeys = (system: string) =>
  makeHomePaths(platformPath.posix, `${system}/map`);

export const homeKeys = makeHomePaths(platformPath.posix, "");

export const buildAndOpen = Effect.fnUntraced(function* (
  files: HomeFiles,
  system: string
) {
  const root = yield* makeHome(files);
  const map = mapIn(root, system);
  const result = yield* runCli(root, ["build", map.home]);

  assert.strictEqual(result.exitCode, 0, result.stderr);

  return yield* openPage(map.pageFile);
}, Effect.provide(NodeServices.layer));

export const proposalsText = (home: string) =>
  readHome(home).pipe(
    Effect.map((files) => files[mapFileNames.proposals] ?? "")
  );

export const serveReviewMap = Effect.fnUntraced(function* (
  files: HomeFiles,
  args: ReadonlyArray<string>
) {
  const root = yield* makeHome({ ...(yield* fullMap), ...files });
  const paths = mapIn(root, "review");
  const serve = yield* startServe(paths.home, ["--port", "0", ...args]);

  return { home: paths.home, paths, root, serve, url: serve.url };
}, Effect.provide(NodeServices.layer));

export const openReviewMap = Effect.fnUntraced(function* (
  files: HomeFiles,
  options?: { readonly edit?: boolean }
) {
  const served = yield* serveReviewMap(files, []);
  const opened = yield* openUrl(served.url, options);

  yield* Effect.promise(() =>
    opened.page.setViewportSize({ height: 800, width: 1280 })
  );

  return { ...served, ...opened };
});

const decodeProposals = Schema.decodeUnknownEffect(ProposalsFile);

export const proposalsIn = Effect.fnUntraced(function* (home: string) {
  const fs = yield* FileSystem.FileSystem;
  const { proposalsFile: file } = homeAt(home);

  if (!(yield* fs.exists(file))) {
    return Option.none<Proposals>();
  }

  const text = yield* fs.readFileString(file);
  const proposals = yield* decodeProposals(text);

  return Option.some(proposals);
}, Effect.provide(NodeServices.layer));

export const proposalsOrEmpty = (home: string) =>
  proposalsIn(home).pipe(Effect.map(Option.getOrElse(() => emptyProposals)));

export const readProposals = Effect.fnUntraced(function* (home: string) {
  const fs = yield* FileSystem.FileSystem;
  const { proposalsFile } = homeAt(home);
  const proposalsJson = yield* fs.readFileString(proposalsFile);

  return yield* decodeProposals(proposalsJson);
}, Effect.provide(NodeServices.layer));

export const waitForRevision = Effect.fnUntraced(function* (
  home: string,
  revision: number
) {
  for (let tries = 0; tries < 150; tries++) {
    const now = yield* proposalsIn(home);

    if (Option.isSome(now) && now.value.revision >= revision) {
      assert.strictEqual(now.value.revision, revision);

      return now.value;
    }

    yield* Effect.sleep("100 millis");
  }

  return assert.fail(`proposals.json never reached revision ${revision}`);
});

const decodeState = Schema.decodeUnknownEffect(Schema.fromJsonString(MapState));

export const pageState = (page: string) =>
  decodeState(
    /id="axonometric-map-state">(?<json>.*?)<\/script>/su.exec(page)?.groups
      ?.json ?? ""
  );
