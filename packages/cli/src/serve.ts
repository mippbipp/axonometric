// oxlint-disable-next-line effecttsgo/node-builtin-import -- NodeHttpServer takes a Node server to listen with
import { createServer } from "node:http";

import {
  formatCount,
  formatProblem,
  historyFolder,
  parseRevisionFileName,
  RevisionNotFound,
  ServerEvent,
  serverPaths,
  splitProblems,
} from "@axonometric/contracts";
import type {
  HistoryList,
  MapState,
  Proposals,
  ServerState,
} from "@axonometric/contracts";
import { ServerApi } from "@axonometric/contracts/api";
import { NodeHttpServer } from "@effect/platform-node";
import {
  Array as Arr,
  Cause,
  Console,
  DateTime,
  Duration,
  Effect,
  FileSystem,
  Latch,
  Layer,
  Option,
  Path,
  Predicate,
  Result,
  Schema,
  Scope,
  Stream,
  String as Str,
  SubscriptionRef,
} from "effect";
import { CliError } from "effect/cli";
import {
  HttpRouter,
  HttpServer,
  HttpServerRequest,
  HttpServerResponse,
} from "effect/http";
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api";

import { acceptPendingLayout } from "./accept-writes.ts";
import { makeAgentDecisions } from "./agent-decisions.ts";
import type { AgentDecisions } from "./agent-decisions.ts";
import { printNotes, rebuild } from "./build.ts";
import { loadHistory, readRevision } from "./history.ts";
import { homePaths, mapFileNames } from "./home-paths.ts";
import type { HomePaths } from "./home-paths.ts";
import { withLock } from "./lock.ts";
import { loadProposals } from "./map-files.ts";
import type { MapInvalid } from "./map-files.ts";
import { openBrowser } from "./open-browser.ts";
import { renderPage } from "./page.ts";
import { writeGuardLayer, writePendingLayout } from "./pending-writes.ts";
import { cliRelease } from "./release.ts";
import {
  addAnswerWrite,
  addNoteWrite,
  addQuestionWrite,
  addSuggestionWrite,
  discardItemWrite,
  dismissWrite,
  editItemWrite,
  freezeWrite,
  reopenWrite,
  setFlowWrite,
  setHopWrite,
  setChapterWrite,
  setGroupWrite,
  setStructureWrite,
} from "./review-writes.ts";
import { recordServer, sameReleaseServer } from "./server-state.ts";

export const defaultPort = 5178;

const portsToTry = 20;

export const defaultHost = "127.0.0.1";

const loopbackHosts = ["localhost", "127.0.0.1", "[::1]"] as const;

const loopbackList = Arr.join(loopbackHosts, ", ");

const wildcardHosts = new Set(["0.0.0.0", "::", "[::]"]);

const settleTime = Duration.millis(100);

const heartbeatInterval = Duration.seconds(15);

export class ServerRunning extends Schema.TaggedError<
  ServerRunning,
  { readonly brand: unique symbol }
>()("ServerRunning", { home: Schema.String, server: Schema.String }) {
  public override get [CliError.userMessage]() {
    return `A server is already running for ${this.home} at ${this.server}. Open that URL, or stop that server first.`;
  }
}

export class PortBusy extends Schema.TaggedError<
  PortBusy,
  { readonly brand: unique symbol }
>()("PortBusy", { host: Schema.String, port: Schema.Int }) {
  public override get [CliError.userMessage]() {
    return `Port ${this.port} on ${this.host} is in use. Pick another with --port, or leave --port out to use the next free port.`;
  }
}

export class NoFreePort extends Schema.TaggedError<
  NoFreePort,
  { readonly brand: unique symbol }
>()("NoFreePort", {
  first: Schema.Int,
  host: Schema.String,
  last: Schema.Int,
}) {
  public override get [CliError.userMessage]() {
    return `Ports ${this.first} to ${this.last} on ${this.host} are all in use. Pick a free one with --port.`;
  }
}

export class ListenFailed extends Schema.TaggedError<
  ListenFailed,
  { readonly brand: unique symbol }
>()("ListenFailed", { host: Schema.String, reason: Schema.String }) {
  public override get [CliError.userMessage]() {
    return `serve could not listen on ${this.host}: ${this.reason}`;
  }
}

export interface ServeOptions {
  readonly allowHosts: ReadonlyArray<string>;
  readonly home: string;
  readonly host: string;
  readonly open: boolean;
  readonly port: Option.Option<number>;
}

interface Held {
  readonly good: MapState;
  readonly history: HistoryList;
  readonly proposals: Proposals;
  readonly rejected: Option.Option<ServerEvent>;
}

const shownState = ({ good, proposals }: Held): MapState => ({
  ...good,
  proposals,
});

const eventsOf = (held: Held): ReadonlyArray<ServerEvent> =>
  Option.match(held.rejected, {
    onNone: () => [
      ServerEvent.cases.MapUpdated.make({ state: shownState(held) }),
    ],
    onSome: (rejected) => [
      rejected,
      ServerEvent.cases.PendingUpdated.make({ proposals: held.proposals }),
    ],
  });

/** A Host header's name: a bracketed IPv6 address, or what's before a `:`. */
const hostPattern = /^(?<name>\[[^\]]*\]|[^:]*)/u;

const hostName = (header: string) => {
  const host = Str.toLowerCase(Str.trim(header));

  return Option.match(Str.match(hostPattern)(host), {
    onNone: () => "",
    onSome: ([name]) => name,
  });
};

/** Brackets an IPv6 address, as a Host header and a URL write it. */
const urlHost = (host: string) =>
  Str.includes(":")(host) && !Str.startsWith("[")(host) ? `[${host}]` : host;

const hostCheck = (answeredHosts: ReadonlySet<string>) =>
  HttpRouter.middleware(
    (httpEffect) =>
      Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) => {
        const header = request.headers.host;

        return header !== undefined && answeredHosts.has(hostName(header))
          ? httpEffect
          : Effect.succeed(
              HttpServerResponse.text(
                `This server only answers requests addressed to ${loopbackList} or a host given with --allow-host.\n`,
                { status: 403 }
              )
            );
      }),
    { global: true }
  );

const isAddressInUse = (cause: unknown) =>
  Predicate.hasProperty(cause, "code") && cause.code === "EADDRINUSE";

const describeError = (cause: unknown) =>
  Predicate.hasProperty(cause, "message") && Predicate.isString(cause.message)
    ? cause.message
    : String(cause);

const listenOn = (host: string, port: number) =>
  Effect.suspend(() => {
    const node = createServer();

    const closeConnections = Effect.addFinalizer(() =>
      Effect.sync(() => {
        node.closeAllConnections();
      })
    );

    return NodeHttpServer.make(() => node, {
      gracefulShutdownTimeout: Duration.seconds(1),
      host,
      port,
    }).pipe(Effect.tap(() => closeConnections));
  }).pipe(
    Effect.asSome,
    Effect.catchTag("ServeError", (failure) =>
      isAddressInUse(failure.cause)
        ? Effect.succeedNone
        : Effect.fail(
            ListenFailed.make({ host, reason: describeError(failure.cause) })
          )
    )
  );

const listen = Effect.fnUntraced(function* (
  host: string,
  port: Option.Option<number>
) {
  if (Option.isSome(port)) {
    const server = yield* listenOn(host, port.value);

    return Option.isSome(server)
      ? server.value
      : yield* PortBusy.make({ host, port: port.value });
  }

  for (let next = defaultPort; next < defaultPort + portsToTry; next++) {
    const server = yield* listenOn(host, next);

    if (Option.isSome(server)) {
      return server.value;
    }
  }

  return yield* NoFreePort.make({
    first: defaultPort,
    host,
    last: defaultPort + portsToTry - 1,
  });
});

const portOf = (server: HttpServer.HttpServer["Service"]) =>
  "port" in server.address ? server.address.port : 0;

const summaryOf = (error: MapInvalid) =>
  `The map has ${formatCount(splitProblems(error.problems).errors.length, "error")}. Open pages keep the last good map until the files are fixed. SYSTEM.md and the HTML are unchanged.`;

const printedRejection = (error: MapInvalid) =>
  Arr.join(
    [
      `${error.home}: ${summaryOf(error)}`,
      ...Arr.map(error.problems, (problem) => `  ${formatProblem(problem)}`),
    ],
    "\n"
  );

const rebuildHeld = (paths: HomePaths) =>
  rebuild(paths, "serve").pipe(
    Effect.tap(printNotes),
    Effect.map(({ proposals, state }) => (held: Held): Held => ({
      ...held,
      good: state,
      proposals,
      rejected: Option.none(),
    })),
    Effect.catchTag("MapInvalid", (invalid) =>
      Effect.as(
        Console.error(printedRejection(invalid)),
        (held: Held): Held => ({
          ...held,
          rejected: Option.some(
            ServerEvent.cases.MapRejected.make({
              problems: invalid.problems,
              summary: summaryOf(invalid),
            })
          ),
        })
      )
    )
  );

const reloadProposals = (paths: HomePaths) =>
  loadProposals(paths).pipe(
    Effect.flatMap(
      Result.match({
        onFailure: (problems) => {
          const lines = Arr.map(
            problems,
            (problem) => `  ${formatProblem(problem)}`
          );

          const message = Arr.join(
            [
              `${paths.home}: ${mapFileNames.proposals} doesn't decode, so serve keeps the pending changes it has.`,
              ...lines,
            ],
            "\n"
          );

          return Effect.as(Console.error(message), (held: Held): Held => held);
        },
        onSuccess: (proposals) =>
          Effect.succeed((held: Held): Held => ({ ...held, proposals })),
      })
    )
  );

const reloadHistory = (paths: HomePaths, known: HistoryList) =>
  loadHistory(paths, known).pipe(
    Effect.map((history) => (held: Held): Held => ({ ...held, history }))
  );

const mapFiles = new Set<string>([mapFileNames.data, mapFileNames.layout]);

const historyChange = historyFolder;

/**
 * Watches the home folder, not the files in it: editors often save by
 * writing a new file and renaming it over the old one, which a watch on the
 * old file would miss. The watch reaches into `history/` too, which may not
 * exist yet. Sends the names of the files that changed in each burst of
 * saves, once the burst settles, with a change to a revision file or to the
 * folder itself named `history`. Resolves `ready` once the watch is in place.
 */
const watchMap = (home: string, ready: Latch.Latch) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;

    return fs
      .watch(home, {
        onReady: () => {
          ready.openUnsafe();
        },
        recursive: true,
      })
      .pipe(
        Stream.flatMap((event) => {
          const name = path.basename(event.path);
          const folder = path.dirname(event.path);

          if (folder === ".") {
            return mapFiles.has(name) ||
              name === mapFileNames.proposals ||
              name === historyChange
              ? Stream.make(name)
              : Stream.empty;
          }

          return folder === historyFolder &&
            Option.isSome(parseRevisionFileName(name))
            ? Stream.make(historyChange)
            : Stream.empty;
        }),
        Stream.groupedWithin(Number.MAX_SAFE_INTEGER, settleTime),
        Stream.map((names) => new Set(names))
      );
  }).pipe(Stream.unwrap);

const heartbeats = Stream.tick(heartbeatInterval).pipe(
  Stream.drop(1),
  Stream.as(ServerEvent.cases.Heartbeat.make({}))
);

const routes = ({
  answeredHosts,
  decisions,
  held,
  paths,
  stopping,
}: {
  readonly answeredHosts: ReadonlySet<string>;
  readonly decisions: AgentDecisions;
  readonly held: SubscriptionRef.SubscriptionRef<Held>;
  readonly paths: HomePaths;
  readonly stopping: Latch.Latch;
}) => {
  const historyEvents = SubscriptionRef.changes(held).pipe(
    Stream.map(({ history }) => history),
    Stream.changes,
    Stream.map((history) => ServerEvent.cases.HistoryUpdated.make({ history }))
  );

  const eventStream = SubscriptionRef.changes(held).pipe(
    Stream.flatMap((current) => Stream.fromIterable(eventsOf(current))),
    Stream.merge(historyEvents),
    Stream.merge(heartbeats),
    Stream.prepend([ServerEvent.cases.Connected.make({ version: cliRelease })]),
    Stream.interruptWhen(stopping.await)
  );

  const eventsFor = (by: string | undefined) =>
    Stream.unwrap(decisions.connected(by).pipe(Effect.as(eventStream)));

  const served = {
    accept: Str.slice(1)(serverPaths.accept),
    answers: Str.slice(1)(serverPaths.answers),
    chapter: Str.slice(1)(serverPaths.chapter),
    discardItem: Str.slice(1)(serverPaths.discardItem),
    dismiss: Str.slice(1)(serverPaths.dismiss),
    editItem: Str.slice(1)(serverPaths.editItem),
    events: Str.slice(1)(serverPaths.events),
    flow: Str.slice(1)(serverPaths.flow),
    freeze: Str.slice(1)(serverPaths.freeze),
    group: Str.slice(1)(serverPaths.group),
    history: Str.slice(1)(serverPaths.history),
    hop: Str.slice(1)(serverPaths.hop),
    notes: Str.slice(1)(serverPaths.notes),
    pendingLayout: Str.slice(1)(serverPaths.pendingLayout),
    questions: Str.slice(1)(serverPaths.questions),
    reopen: Str.slice(1)(serverPaths.reopen),
    structure: Str.slice(1)(serverPaths.structure),
    suggestions: Str.slice(1)(serverPaths.suggestions),
    version: cliRelease,
  };

  const tell = (proposals: Proposals) =>
    SubscriptionRef.update(held, (current) => ({ ...current, proposals }));

  const mapHandlers = HttpApiBuilder.group(ServerApi, "map", (group) =>
    group
      .handle("page", () =>
        SubscriptionRef.get(held).pipe(
          Effect.flatMap((current) => renderPage(shownState(current), served)),
          Effect.map((body) =>
            HttpApiSchema.withHeaders({
              body,
              headers: { "cache-control": "no-store" } as const,
            })
          ),
          Effect.orDie
        )
      )
      .handle("state", () => Effect.map(SubscriptionRef.get(held), shownState))
      .handle("events", ({ query }) => Effect.succeed(eventsFor(query.by)))
      .handle("status", ({ query }) => decisions.status(query.since))
  );

  const historyHandlers = HttpApiBuilder.group(ServerApi, "history", (group) =>
    group
      .handle("list", () =>
        Effect.map(SubscriptionRef.get(held), ({ history }) => history)
      )
      .handle("revision", ({ params }) =>
        readRevision(paths, params.n).pipe(
          Effect.flatMap(
            Option.match({
              onNone: () => RevisionNotFound.make({ revision: params.n }),
              onSome: Effect.succeed,
            })
          )
        )
      )
  );

  const proposalHandlers = HttpApiBuilder.group(
    ServerApi,
    "proposals",
    (group) =>
      group
        .handle("putLayout", ({ payload }) =>
          SubscriptionRef.get(held).pipe(
            Effect.flatMap(({ good }) =>
              writePendingLayout(
                paths,
                { data: good.data, hops: good.data.hops, write: payload },
                (proposals, discarded) =>
                  decisions.record(discarded, "discarded").pipe(
                    Effect.andThen(
                      SubscriptionRef.update(held, (current) => ({
                        ...current,
                        proposals,
                      }))
                    )
                  )
              )
            ),
            Effect.catchTag(
              [
                "PlatformError",
                "LockHeld",
                "SchemaError",
                "OutputExists",
                "PutBackFailed",
              ],
              Effect.die
            )
          )
        )
        .handle("accept", ({ payload }) =>
          acceptPendingLayout(
            paths,
            payload,
            ({ accepted, history, proposals, state }) =>
              decisions.record(accepted, "accepted").pipe(
                Effect.andThen(
                  SubscriptionRef.update(held, (current) => ({
                    ...current,
                    good: state,
                    history,
                    proposals,
                    rejected: Option.none(),
                  }))
                )
              )
          ).pipe(
            Effect.catchTag(
              [
                "PlatformError",
                "LockHeld",
                "SchemaError",
                "BadArgument",
                "EditorNotBuilt",
                "OutputExists",
                "PutBackFailed",
              ],
              Effect.die
            )
          )
        )
  );

  const reviewing =
    <P, A, E, R>(
      write: (
        paths: HomePaths,
        payload: P,
        written: (proposals: Proposals) => Effect.Effect<void>
      ) => Effect.Effect<A, E, R>
    ) =>
    ({ payload }: { readonly payload: P }) =>
      write(paths, payload, tell);

  const reviewHandlers = HttpApiBuilder.group(ServerApi, "review", (group) =>
    group
      .handle("addNote", reviewing(addNoteWrite))
      .handle("editItem", reviewing(editItemWrite))
      .handle("discardItem", reviewing(discardItemWrite))
      .handle("addSuggestion", reviewing(addSuggestionWrite))
      .handle("addAnswer", reviewing(addAnswerWrite))
      .handle("addQuestion", reviewing(addQuestionWrite))
      .handle("setStructure", reviewing(setStructureWrite))
      .handle("setHop", reviewing(setHopWrite))
      .handle("setFlow", reviewing(setFlowWrite))
      .handle("setGroup", reviewing(setGroupWrite))
      .handle("setChapter", reviewing(setChapterWrite))
      .handle("freeze", reviewing(freezeWrite))
      .handle("dismiss", reviewing(dismissWrite))
      .handle("reopen", reviewing(reopenWrite))
  );

  const api = HttpApiBuilder.layer(ServerApi).pipe(
    Layer.provide([
      mapHandlers,
      historyHandlers,
      proposalHandlers,
      reviewHandlers,
    ]),
    Layer.provide(writeGuardLayer)
  );

  return Layer.mergeAll(api, hostCheck(answeredHosts)).pipe(
    Layer.provide(NodeHttpServer.layerHttpServices)
  );
};

export const openBrowserOrSay = (url: string) =>
  openBrowser(url).pipe(
    Effect.catchTag("OpenerFailed", () =>
      Console.error(`serve could not open a browser. Open ${url} yourself.`)
    )
  );

export const serve = Effect.fn("serve")(function* (options: ServeOptions) {
  const { home, host } = options;
  const paths = yield* homePaths(home);
  const scope = yield* Effect.scope;

  const other = yield* sameReleaseServer(paths);

  if (Option.isSome(other)) {
    return yield* ServerRunning.make({ home, server: other.value.url });
  }

  const first = yield* rebuild(paths, "serve");

  yield* printNotes(first);

  const held = yield* SubscriptionRef.make<Held>({
    good: first.state,
    history: yield* loadHistory(paths, []),
    proposals: first.proposals,
    rejected: Option.none(),
  });

  const watching = yield* Latch.make();

  const onMapChange = rebuildHeld(paths).pipe(
    Effect.flatMap((next) => SubscriptionRef.update(held, next)),
    Effect.catchCause((cause) =>
      Console.error(`serve could not rebuild the map: ${Cause.pretty(cause)}`)
    )
  );

  const onProposalsChange = reloadProposals(paths).pipe(
    Effect.flatMap((next) => SubscriptionRef.update(held, next)),
    Effect.catchCause((cause) =>
      Console.error(
        `serve could not read ${mapFileNames.proposals}: ${Cause.pretty(cause)}`
      )
    )
  );

  const onHistoryChange = Effect.gen(function* () {
    yield* withLock(paths, "serve");

    const { history } = yield* SubscriptionRef.get(held);

    const reloadedHistory = yield* reloadHistory(paths, history);
    yield* SubscriptionRef.update(held, reloadedHistory);
  }).pipe(
    Effect.scoped,
    Effect.catchCause((cause) =>
      Console.error(`serve could not read history/: ${Cause.pretty(cause)}`)
    )
  );

  yield* watchMap(home, watching).pipe(
    Stream.runForEach((names) =>
      Effect.gen(function* () {
        const changed = [...names];

        if (Arr.some(changed, (name) => mapFiles.has(name))) {
          yield* onMapChange;
        } else if (
          Arr.some(changed, (name) => name === mapFileNames.proposals)
        ) {
          yield* onProposalsChange;
        }

        if (Arr.some(changed, (name) => name === historyChange)) {
          yield* onHistoryChange;
        }
      })
    ),
    Effect.catchCause((cause) =>
      Console.error(
        `serve stopped watching ${home}: ${Cause.pretty(cause)} Restart serve to pick up changes again.`
      )
    ),
    Effect.forkIn(scope)
  );

  yield* watching.await;

  const answeredHosts = new Set([
    ...loopbackHosts,
    ...Arr.map(options.allowHosts, hostName),
    ...(wildcardHosts.has(host) ? [] : [hostName(urlHost(host))]),
  ]);

  const stopping = yield* Latch.make();

  const decisions = yield* makeAgentDecisions;

  const app = yield* HttpRouter.toHttpEffect(
    routes({
      answeredHosts,
      decisions,
      held,
      paths,
      stopping,
    })
  );

  const urlHostName = wildcardHosts.has(host) ? defaultHost : urlHost(host);
  const bound = hostName(urlHost(host));

  const state = yield* Effect.gen(function* () {
    const lock = yield* withLock(paths, "serve");

    const raced = yield* sameReleaseServer(paths);

    if (Option.isSome(raced)) {
      return yield* ServerRunning.make({ home, server: raced.value.url });
    }

    const server = yield* listen(host, options.port).pipe(Scope.provide(scope));

    // A defect answers 500 with an empty body, so print why. Refusals are
    // typed failures with their own answers, and a closed connection is an
    // interruption, so neither is printed.
    const answering = app.pipe(
      Effect.tapCause((cause) =>
        Cause.hasDies(cause)
          ? Console.error(
              `serve could not answer a request: ${Cause.pretty(cause)}`
            )
          : Effect.void
      )
    );

    yield* HttpServer.serveEffect()(answering).pipe(
      Effect.provideService(HttpServer.HttpServer, server),
      Scope.provide(scope)
    );

    // Finalizers run last first, so open event streams end before the
    // server waits for its connections to close.
    yield* Scope.addFinalizer(scope, stopping.open);

    if (!Arr.some(loopbackHosts, (name) => name === bound)) {
      yield* Console.error(
        `serve is listening on ${host}, so other machines on the network can reach it. It still only answers requests addressed to ${loopbackList}${wildcardHosts.has(host) ? "" : `, ${host}`} or a host given with --allow-host.`
      );
    }

    const now = yield* DateTime.now;
    const since = DateTime.formatIso(now);

    const recorded: ServerState = {
      pid: process.pid,
      since,
      url: `http://${urlHostName}:${portOf(server)}`,
      version: cliRelease,
    };

    yield* recordServer(lock, paths, recorded).pipe(Scope.provide(scope));

    return recorded;
  }).pipe(Effect.scoped);

  yield* Console.log(`Serving ${home} at ${state.url}. Press Ctrl-C to stop.`);

  if (options.open) {
    yield* openBrowserOrSay(state.url).pipe(Effect.forkIn(scope));
  }

  return yield* Effect.never;
}, Effect.scoped);
