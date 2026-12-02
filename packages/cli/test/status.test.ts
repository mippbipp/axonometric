import { RecordedServer, ServerStatus } from "@axonometric/contracts";
import type {
  AcceptWrite,
  LayoutChange,
  PendingLayoutWrite,
} from "@axonometric/contracts";
import {
  NodeHttpClient,
  NodeHttpServer,
  NodeServices,
} from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import {
  Array as Arr,
  Clock,
  DateTime,
  Effect,
  Option,
  Fiber,
  FileSystem,
  Ref,
  Stream,
  Schedule,
  Schema,
} from "effect";
import {
  HttpClient,
  HttpClientRequest,
  HttpServer,
  HttpServerResponse,
} from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { makeAgentDecisions, maxDecisions } from "../src/agent-decisions.ts";
import { cliRelease } from "../src/release.ts";
import { openUrl } from "./browser.ts";
import { minimalMap } from "./fixtures.ts";
import {
  makeHome,
  mapIn,
  mapKeys,
  readProposals,
  runCli,
  serveReviewMap,
} from "./harness.ts";
import { moveOf, write } from "./revisions.ts";

const Report = Schema.Struct({
  decisions: Schema.optionalKey(ServerStatus.fields.decisions),
  engineerPages: Schema.optionalKey(Schema.Int),
  home: Schema.String,
  now: Schema.optionalKey(ServerStatus.fields.now),
  pages: Schema.optionalKey(Schema.Int),
  running: Schema.Boolean,
  truncated: Schema.optionalKey(ServerStatus.fields.truncated),
});

const decodeReport = Schema.decodeUnknownEffect(Schema.fromJsonString(Report));

const encodeRecorded = Schema.encodeEffect(
  Schema.fromJsonString(RecordedServer)
);

const statusOf = Effect.fnUntraced(function* (home: string, since?: string) {
  const result = yield* runCli(home, [
    "status",
    home,
    "--json",
    ...(since === undefined ? [] : ["--since", since]),
  ]);

  assert.strictEqual(result.exitCode, 0, result.stderr);

  return yield* decodeReport(result.stdout);
});

const nowOf = (report: typeof Report.Type) => {
  assert.isDefined(report.now);

  return DateTime.formatIso(report.now);
};

const openPage = Effect.fnUntraced(function* (url: string, by?: string) {
  const events = new URL("/api/events", url);

  if (by !== undefined) {
    events.searchParams.set("by", by);
  }

  const reading = yield* HttpClient.HttpClient.use((client) =>
    client.execute(HttpClientRequest.get(events))
  ).pipe(
    Effect.flatMap((response) => Stream.runDrain(response.stream)),
    Effect.scoped,
    Effect.forkScoped
  );

  return { close: Fiber.interrupt(reading) };
});

const waitForPages = (home: string, pages: number, engineer = pages) =>
  statusOf(home).pipe(
    Effect.filterOrFail(
      (report) => report.pages === pages && report.engineerPages === engineer,
      (report) =>
        `status reports ${report.pages} pages, ${report.engineerPages} the engineer's, not ${pages} and ${engineer}`
    ),
    Effect.retry({ schedule: Schedule.spaced("100 millis"), times: 200 }),
    Effect.orDie
  );

const proposeVia = Effect.fnUntraced(function* (
  home: string,
  [structure, flag, value, reason]: readonly [string, string, string, string]
) {
  const result = yield* runCli(home, [
    "layout",
    home,
    structure,
    flag,
    value,
    "--propose",
    "--reason",
    reason,
  ]);

  assert.strictEqual(result.exitCode, 0, result.stderr);
});

const touches = (change: LayoutChange, structure: string) =>
  change.kind === "move"
    ? Arr.some(change.moves, ({ target }) => target.id === structure)
    : change.kind === "resize" && change.target.id === structure;

const idOf = (changes: ReadonlyArray<LayoutChange>, structure: string) =>
  Arr.findFirst(changes, (change) => touches(change, structure)).pipe(
    Option.map(({ id }) => id),
    Option.getOrThrowWith(() => new Error(`no change for ${structure}`))
  );

const stubServer = (
  answer: Effect.Effect<HttpServerResponse.HttpServerResponse>
) =>
  Effect.gen(function* () {
    const asked = yield* Ref.make(0);

    yield* HttpServer.serveEffect()(
      Ref.update(asked, (count) => count + 1).pipe(Effect.andThen(answer))
    );

    const url = yield* HttpServer.addressFormattedWith(Effect.succeed);
    const root = yield* makeHome({
      ...(yield* minimalMap),
      [mapKeys("pipeline").serverStateFile]: yield* encodeRecorded({
        pid: process.pid,
        since: "2026-11-01T09:00:00.000Z",
        url,
        version: cliRelease,
      }),
    });

    return { asked, home: mapIn(root, "pipeline").home, url };
  });

const statusReply = (version: string) =>
  HttpServerResponse.jsonUnsafe({
    decisions: [],
    engineerPages: 2,
    now: "2026-11-01T09:00:00.000Z",
    pages: 2,
    truncated: false,
    version,
  });

describe("status --json", () => {
  it.live("reports no server as not running, with no pages", () =>
    Effect.gen(function* () {
      const files = yield* minimalMap;
      const root = yield* makeHome(files);
      const { home } = mapIn(root, "pipeline");

      const report = yield* statusOf(home);

      assert.deepStrictEqual(report, { home, running: false });

      const text = yield* runCli(home, ["status", home]);

      assert.include(text.stdout, "No server is running");
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.live(
    "counts the pages that hold the events stream open",
    () =>
      Effect.gen(function* () {
        const { home, url } = yield* serveReviewMap({}, []);

        const none = yield* statusOf(home);

        assert.strictEqual(none.running, true);
        assert.strictEqual(none.pages, 0);
        assert.isDefined(none.now);

        const first = yield* openPage(url);
        const second = yield* openPage(url);

        yield* waitForPages(home, 2);
        yield* first.close;

        const one = yield* waitForPages(home, 1);

        assert.strictEqual(one.running, true);

        const text = yield* runCli(home, ["status", home]);

        assert.include(text.stdout, "1 page connected");

        yield* second.close;
        yield* waitForPages(home, 0);
      }).pipe(
        Effect.provide([NodeServices.layer, NodeHttpClient.layerNodeHttp])
      ),
    60_000
  );

  it.live(
    "counts an engineer's page, an agent's page and both together apart",
    () =>
      Effect.gen(function* () {
        const { home, url } = yield* serveReviewMap({}, []);

        const agent = yield* openPage(url, "agent");

        yield* waitForPages(home, 1, 0);

        const engineer = yield* openPage(url);

        const both = yield* waitForPages(home, 2, 1);

        assert.strictEqual(both.pages, 2);

        const text = yield* runCli(home, ["status", home]);

        assert.include(
          text.stdout,
          "2 pages connected, 1 of them the engineer's"
        );

        yield* agent.close;
        yield* waitForPages(home, 1, 1);
        yield* engineer.close;
        yield* waitForPages(home, 0);
      }).pipe(
        Effect.provide([NodeServices.layer, NodeHttpClient.layerNodeHttp])
      ),
    60_000
  );

  it.live(
    "counts any other by value as the engineer's, so only the agent's own mark lowers the count",
    () =>
      Effect.gen(function* () {
        const { home, url } = yield* serveReviewMap({}, []);

        yield* openPage(url, "engineer");
        yield* openPage(url, "AGENT");
        yield* waitForPages(home, 2);
      }).pipe(
        Effect.provide([NodeServices.layer, NodeHttpClient.layerNodeHttp])
      ),
    60_000
  );

  it.live(
    "a real page counts as the engineer's unless it carries ?by=agent or runs under automation",
    () =>
      Effect.gen(function* () {
        const { home, url } = yield* serveReviewMap({}, []);

        const notAutomated =
          "Object.defineProperty(navigator, 'webdriver', { get: () => false });";

        yield* openUrl(url, { initScript: notAutomated });
        yield* waitForPages(home, 1, 1);

        yield* openUrl(`${url}?by=agent`, { initScript: notAutomated });
        yield* waitForPages(home, 2, 1);

        yield* openUrl(url);
        yield* waitForPages(home, 3, 1);
      }).pipe(
        Effect.provide([NodeServices.layer, NodeHttpClient.layerNodeHttp])
      ),
    60_000
  );

  for (const { label, version } of [
    { label: "another release", version: "0.0.9" },
    {
      label: "a version from before versions were recorded",
      version: undefined,
    },
  ]) {
    it.live(
      `refuses a server ${label} started without asking it anything, saying to restart it`,
      () =>
        Effect.gen(function* () {
          const url = "http://127.0.0.1:5999";
          const recorded = {
            pid: process.pid,
            since: "2026-11-01T09:00:00.000Z",
            url,
          };

          const root = yield* makeHome({
            ...(yield* minimalMap),
            [mapKeys("pipeline").serverStateFile]: yield* encodeRecorded(
              version === undefined ? recorded : { ...recorded, version }
            ),
          });

          const { home } = mapIn(root, "pipeline");

          const text = yield* runCli(home, ["status", home]);
          const json = yield* runCli(home, ["status", home, "--json"]);

          for (const result of [text, json]) {
            assert.notStrictEqual(result.exitCode, 0);
            assert.include(result.stderr, url);
            assert.include(result.stderr, `process ${process.pid}`);
            assert.include(
              result.stderr,
              version === undefined
                ? "an older axonometric"
                : `axonometric ${version}`
            );
            assert.include(result.stderr, `this is axonometric ${cliRelease}`);
            assert.include(result.stderr, "run axonometric serve again");
            assert.strictEqual(result.stdout, "");
          }
        }).pipe(Effect.provide(NodeServices.layer))
    );
  }

  it.live(
    "refuses a reply from another release, as when a new server took the port after the state file was read",
    () =>
      Effect.gen(function* () {
        const { asked, home, url } = yield* stubServer(
          Effect.succeed(statusReply("0.0.9"))
        );

        const result = yield* runCli(home, ["status", home, "--json"]);

        assert.notStrictEqual(result.exitCode, 0);
        assert.include(result.stderr, url);
        assert.include(result.stderr, "was started by axonometric 0.0.9");
        assert.strictEqual(result.stdout, "");
        const answered = yield* Ref.get(asked);

        assert.strictEqual(answered, 1, "requests answered");
      }).pipe(
        Effect.scoped,
        Effect.provide([NodeServices.layer, NodeHttpServer.layerTest])
      )
  );

  for (const { label, reply, says } of [
    {
      label: "no release, as a server from before releases were recorded",
      reply: { pages: 2 },
      says: "was started by an older axonometric",
    },
    {
      label: "another release and a shape this CLI doesn't read",
      reply: { pages: "two", version: "0.0.9" },
      says: "was started by axonometric 0.0.9",
    },
  ]) {
    it.live(`refuses a reply with ${label}, saying to restart`, () =>
      Effect.gen(function* () {
        const { home } = yield* stubServer(
          Effect.succeed(HttpServerResponse.jsonUnsafe(reply))
        );

        const result = yield* runCli(home, ["status", home, "--json"]);

        assert.notStrictEqual(result.exitCode, 0);
        assert.include(result.stderr, says);
        assert.include(result.stderr, "run axonometric serve again");
      }).pipe(
        Effect.scoped,
        Effect.provide([NodeServices.layer, NodeHttpServer.layerTest])
      )
    );
  }

  it.live(
    "says the server didn't answer when it takes the connection and never replies",
    () =>
      Effect.gen(function* () {
        const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
        const silent = yield* spawner.spawn(
          ChildProcess.make(process.execPath, [
            "-e",
            'const server = require("node:net").createServer(() => {}); server.listen(0, "127.0.0.1", () => console.log(server.address().port));',
          ])
        );
        const port = yield* silent.stdout.pipe(
          Stream.decodeText(),
          Stream.splitLines,
          Stream.runHead,
          Effect.map(Option.getOrThrow)
        );
        const url = `http://127.0.0.1:${port}`;
        const root = yield* makeHome({
          ...(yield* minimalMap),
          [mapKeys("pipeline").serverStateFile]: yield* encodeRecorded({
            pid: Number(silent.pid),
            since: "2026-11-01T09:00:00.000Z",
            url,
            version: cliRelease,
          }),
        });
        const { home } = mapIn(root, "pipeline");
        const started = yield* Clock.currentTimeMillis;

        const result = yield* runCli(home, ["status", home]);
        const took = (yield* Clock.currentTimeMillis) - started;

        assert.notStrictEqual(result.exitCode, 0);
        assert.include(result.stderr, url);
        assert.include(result.stderr, "didn't answer");
        assert.include(result.stderr, "no reply in 5s");
        assert.isBelow(took, 30_000, "ms status waited");
      }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
    60_000
  );

  it.live(
    "lists the engineer's accepts and discards of agent changes after --since",
    () =>
      Effect.gen(function* () {
        const { home, url } = yield* serveReviewMap({}, []);
        const before = yield* statusOf(home);

        assert.notProperty(before, "decisions");
        assert.notProperty(before, "truncated");

        yield* proposeVia(home, ["page", "--y", "3", "Tidy the loop"]);
        yield* proposeVia(home, ["server", "--w", "3", "Tidy the loop"]);
        yield* proposeVia(home, ["proposals", "--y", "4", "Make room"]);

        const start = nowOf(before);
        const proposals = yield* readProposals(home);
        const pageId = idOf(proposals.layout, "page");
        const serverId = idOf(proposals.layout, "server");
        const engineer = moveOf("e1", "upstream", { x: 30, y: 30 });

        const saved = yield* write(url, {
          body: {
            baseFileRevision: proposals.revision,
            layout: [
              ...Arr.filter(proposals.layout, ({ id }) => id !== serverId),
              engineer,
            ],
          },
          method: "put",
          target: "/api/proposals/layout",
        });

        assert.strictEqual(saved.status, 200, saved.body);

        const accepted = yield* write(url, {
          body: {
            baseFileRevision: proposals.revision + 1,
            changeIds: [pageId, engineer.id],
          },
          method: "post",
          target: "/api/proposals/accept",
        });

        assert.strictEqual(accepted.status, 200, accepted.body);

        const after = yield* statusOf(home, start);

        assert.deepStrictEqual(
          Arr.map(after.decisions ?? [], ({ change, decision }) => [
            change.id,
            decision,
          ]),
          [
            [serverId, "discarded"],
            [pageId, "accepted"],
          ]
        );

        assert.strictEqual(after.truncated, false);

        const startTime = DateTime.makeUnsafe(start);

        for (const { at, change } of after.decisions ?? []) {
          assert.strictEqual(change.by, "agent");
          assert.isTrue(DateTime.isGreaterThan(at, startTime));
        }

        const next = yield* statusOf(home, nowOf(after));

        assert.deepStrictEqual(next.decisions, []);
        assert.strictEqual(next.truncated, false);
      }).pipe(Effect.provide(NodeServices.layer)),
    60_000
  );

  it.live(
    "lists nothing for a write the server refuses",
    () =>
      Effect.gen(function* () {
        const { home, url } = yield* serveReviewMap({}, []);

        yield* proposeVia(home, ["page", "--y", "3", "Tidy the loop"]);

        const first = yield* statusOf(home);
        const start = nowOf(first);
        const proposals = yield* readProposals(home);
        const agentChange = yield* Effect.fromNullishOr(proposals.layout[0]);

        const asEngineer = yield* write(url, {
          body: {
            baseFileRevision: proposals.revision,
            layout: [{ ...agentChange, by: "engineer" }],
          },
          method: "put",
          target: "/api/proposals/layout",
        });

        assert.strictEqual(asEngineer.status, 422, asEngineer.body);

        const stale = yield* write(url, {
          body: { baseFileRevision: proposals.revision + 7, layout: [] },
          method: "put",
          target: "/api/proposals/layout",
        });

        assert.strictEqual(stale.status, 409, stale.body);

        const after = yield* statusOf(home, start);

        assert.deepStrictEqual(after.decisions, []);
      }).pipe(Effect.provide(NodeServices.layer)),
    60_000
  );

  it.live.each([
    {
      body: (revision: number, _id: string): PendingLayoutWrite => ({
        baseFileRevision: revision,
        layout: [],
      }),
      decision: "discarded",
      method: "put",
      name: "discards",
      target: "/api/proposals/layout",
    },
    {
      body: (revision: number, id: string): AcceptWrite => ({
        baseFileRevision: revision,
        changeIds: [id],
      }),
      decision: "accepted",
      method: "post",
      name: "accepts",
      target: "/api/proposals/accept",
    },
  ] as const)(
    "lists nothing for an agent change the server $name until the files are saved",
    ({ body, decision, method, target }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { home, paths, url } = yield* serveReviewMap({}, []);

        yield* proposeVia(home, ["page", "--y", "3", "Tidy the loop"]);

        const value_1 = yield* statusOf(home);
        const start = nowOf(value_1);
        const proposals = yield* readProposals(home);
        const id = yield* Effect.fromNullishOr(proposals.layout[0]?.id);
        const request = {
          body: body(proposals.revision, id),
          method,
          target,
        };
        const blocked = `${paths.proposalsFile}.${process.pid}.tmp`;

        yield* fs.makeDirectory(blocked);

        const failed = yield* write(url, request);

        assert.strictEqual(failed.status, 500, failed.body);
        assert.deepStrictEqual((yield* statusOf(home, start)).decisions, []);

        yield* fs.remove(blocked, { recursive: true });

        const saved = yield* write(url, request);

        assert.strictEqual(saved.status, 200, saved.body);

        const after = yield* statusOf(home, start);

        assert.deepStrictEqual(
          Arr.map(after.decisions ?? [], (entry) => [
            entry.change.id,
            entry.decision,
          ]),
          [[id, decision]]
        );
      }).pipe(Effect.provide(NodeServices.layer)),
    60_000
  );

  it.live(
    "refuses a --since that isn't a date and time, and --since without --json",
    () =>
      Effect.gen(function* () {
        const files = yield* minimalMap;
        const root = yield* makeHome(files);
        const { home } = mapIn(root, "pipeline");

        const bad = yield* runCli(home, [
          "status",
          home,
          "--json",
          "--since",
          "yesterday",
        ]);

        assert.notStrictEqual(bad.exitCode, 0);
        assert.include(bad.stderr, "--since takes a date and time");
        assert.include(bad.stderr, "2026-11-20T09:30:00.000Z");
        assert.include(bad.stderr, '"yesterday"');

        const plain = yield* runCli(home, [
          "status",
          home,
          "--since",
          "2026-11-20T09:30:00.000Z",
        ]);

        assert.notStrictEqual(plain.exitCode, 0);
        assert.include(plain.stderr, "--since only works with --json");
      }).pipe(Effect.provide(NodeServices.layer))
  );
});

const agentMove = (id: string): LayoutChange => ({
  ...moveOf(id, "page", { x: 1, y: 1 }),
  by: "agent",
});

describe("the decision log", () => {
  it.effect(
    "keeps the last 50, oldest first, each later than the one before",
    () =>
      Effect.gen(function* () {
        const log = yield* makeAgentDecisions;
        const epoch = DateTime.makeUnsafe(0);

        for (const n of Arr.range(1, maxDecisions + 1)) {
          yield* log.record([agentMove(`c${n}`)], "discarded");
        }

        yield* log.record([moveOf("mine", "page", { x: 1, y: 1 })], "accepted");

        const { decisions } = yield* log.status(epoch);

        assert.strictEqual(decisions.length, maxDecisions);
        assert.strictEqual(decisions[0]?.change.id, "c2");
        assert.strictEqual(decisions.at(-1)?.change.id, `c${maxDecisions + 1}`);

        for (const [index, { at }] of decisions.entries()) {
          const earlier = decisions[index - 1];

          assert.isTrue(
            earlier === undefined || DateTime.isGreaterThan(at, earlier.at)
          );
        }
      })
  );

  it.effect("says when the cap dropped decisions after --since", () =>
    Effect.gen(function* () {
      const log = yield* makeAgentDecisions;
      const epoch = DateTime.makeUnsafe(0);
      const dropped = 10;

      assert.isFalse((yield* log.status(epoch)).truncated);

      for (const n of Arr.range(1, maxDecisions)) {
        yield* log.record([agentMove(`c${n}`)], "accepted");
      }

      assert.isFalse((yield* log.status(epoch)).truncated);

      const newestDropped = (yield* log.status(epoch)).decisions[dropped - 1];

      assert.strictEqual(newestDropped?.change.id, `c${dropped}`);

      for (const n of Arr.range(maxDecisions + 1, maxDecisions + dropped)) {
        yield* log.record([agentMove(`c${n}`)], "accepted");
      }

      const all = yield* log.status(epoch);

      assert.strictEqual(all.decisions.length, maxDecisions);
      assert.isTrue(all.truncated);

      const before = DateTime.subtract(newestDropped?.at ?? epoch, {
        milliseconds: 1,
      });

      assert.isTrue((yield* log.status(before)).truncated);

      const fromEdge = yield* log.status(newestDropped?.at);

      assert.isFalse(fromEdge.truncated);
      assert.strictEqual(fromEdge.decisions.length, maxDecisions);

      const again = yield* log.status(all.now);

      assert.isFalse(again.truncated);
      assert.deepStrictEqual(again.decisions, []);
    })
  );

  it.effect(
    "never loses or repeats a decision made right after a status reply",
    () =>
      Effect.gen(function* () {
        const log = yield* makeAgentDecisions;

        const first = yield* log.status();

        yield* log.record([agentMove("c1")], "accepted");

        const second = yield* log.status(first.now);

        assert.deepStrictEqual(
          Arr.map(second.decisions, ({ change }) => change.id),
          ["c1"]
        );
        assert.deepStrictEqual((yield* log.status(second.now)).decisions, []);
      })
  );
});
