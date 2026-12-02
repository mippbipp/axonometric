import {
  MapFilesUnreadable,
  MapState,
  Proposals,
  ServerEvent,
} from "@axonometric/contracts";
import type { LayoutChange } from "@axonometric/contracts";
import { NodeHttpClient, NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import {
  Array as Arr,
  Effect,
  Fiber,
  FileSystem,
  Latch,
  Layer,
  Ref,
  Schedule,
  Path,
  Schema,
  Stream,
  String as Str,
} from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";

import { acceptPendingLayout } from "../src/accept-writes.ts";
import { Git } from "../src/git.ts";
import type { HomePaths } from "../src/home-paths.ts";
import { loadMap } from "../src/map-files.ts";
import { writePendingLayout } from "../src/pending-writes.ts";
import { fullMap } from "./fixtures.ts";
import {
  makeHome,
  runCli,
  serveReviewMap,
  startServe,
  mapKeys,
  mapIn,
  homeAt,
} from "./harness.ts";
import { moveOf, ownOrigin, writeText } from "./revisions.ts";
import type { Sent } from "./revisions.ts";

const pendingLayout = "/api/proposals/layout";

const servedWith = (args: ReadonlyArray<string>) => serveReviewMap({}, args);

const served = servedWith([]);

const WriteBody = Schema.Struct({
  baseFileRevision: Schema.optionalKey(Schema.Finite),
  file: Schema.optionalKey(Schema.String),
  layout: Schema.optionalKey(Schema.Array(Schema.Unknown)),
});

const toJson = (value: typeof WriteBody.Type) =>
  Schema.encodeEffect(Schema.fromJsonString(WriteBody))(value).pipe(
    Effect.orDie
  );

const decodeProposals = Schema.decodeUnknownEffect(
  Schema.fromJsonString(Proposals)
);

const gitServices = Layer.merge(
  NodeServices.layer,
  Git.layer.pipe(Layer.provide(NodeServices.layer))
);

const tellAfterDelay = (told: Ref.Ref<ReadonlyArray<string>>, name: string) =>
  Effect.sleep(name === "A" ? "300 millis" : "0 millis").pipe(
    Effect.andThen(Ref.update(told, (names) => [...names, name]))
  );

const lockTaken = (paths: HomePaths) =>
  FileSystem.FileSystem.use((fs) => fs.exists(paths.lockFile)).pipe(
    Effect.filterOrFail(
      (exists) => exists,
      () => "the lock is not taken yet"
    ),
    Effect.retry({ schedule: Schedule.spaced("5 millis"), times: 400 }),
    Effect.orDie
  );

const decodeUnreadable = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.Struct({ problems: MapFilesUnreadable.fields.problems })
  )
);

const decodeStale = Schema.decodeUnknownEffect(
  Schema.fromJsonString(
    Schema.TaggedStruct("StaleProposals", { proposals: Proposals })
  )
);

const put = (
  url: string,
  headers: Readonly<Record<string, string>>,
  body: Effect.Effect<string>
) =>
  Effect.flatMap(body, (text) =>
    writeText(url, {
      body: text,
      headers,
      method: "put",
      target: pendingLayout,
    })
  );

const chunk = new Uint8Array(64 * 1024).fill(32);

const putChunked = (
  url: string,
  headers: Readonly<Record<string, string>>,
  count: number
) => {
  const body = Stream.fromIterable(Arr.replicate(chunk, count));

  return HttpClient.HttpClient.use((client) =>
    client.execute(
      HttpClientRequest.put(new URL(pendingLayout, url)).pipe(
        HttpClientRequest.setHeaders(headers),
        HttpClientRequest.bodyStream(body, { contentType: "application/json" })
      )
    )
  ).pipe(
    Effect.map((response): Sent => ({ body: "", status: response.status })),
    Effect.scoped,
    Effect.orDie,
    Effect.provide(NodeHttpClient.layerNodeHttp)
  );
};

const decodeState = Schema.decodeUnknownEffect(Schema.fromJsonString(MapState));

const decodeEvent = Schema.decodeUnknownEffect(
  Schema.fromJsonString(ServerEvent)
);

const getState = (url: string) =>
  HttpClient.HttpClient.use((client) =>
    client.get(new URL("/api/state", url))
  ).pipe(
    Effect.flatMap((response) => response.text),
    Effect.flatMap(decodeState),
    Effect.scoped,
    Effect.orDie,
    Effect.provide(NodeHttpClient.layerNodeHttp)
  );

const pageXOf = (state: MapState) => {
  const [first] = state.proposals?.layout ?? [];

  return first?.kind === "move" ? (first.moves[0]?.position.x ?? 0) : 0;
};

const asProxied = (origin: string) => ({
  "content-type": "application/json",
  host: "map.example.test",
  origin,
});

const pageAt = (x: number, y = 3): LayoutChange => ({
  by: "engineer",
  id: "m1",
  kind: "move",
  moves: [{ position: { x, y }, target: { id: "page", kind: "structure" } }],
});

const moveBody = (baseFileRevision: number, x: number) =>
  toJson({ baseFileRevision, layout: [pageAt(x)] });

const snapshot = Effect.fnUntraced(function* (home: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const entries = yield* fs.readDirectory(home);
  const files: Record<string, string> = {};

  for (const entry of entries) {
    const info = yield* fs.stat(path.join(home, entry));

    if (info.type === "File") {
      files[entry] = yield* fs.readFileString(path.join(home, entry));
    }
  }

  return files;
}, Effect.provide(NodeServices.layer));

const assertRefused = Effect.fnUntraced(function* (
  home: string,
  status: number,
  send: Effect.Effect<Sent>
) {
  const before = yield* snapshot(home);
  const sent = yield* send;

  assert.strictEqual(sent.status, status, sent.body);
  const filesAfter = yield* snapshot(home);
  assert.deepStrictEqual(filesAfter, before);

  return sent;
});

describe("writing pending layout changes over HTTP", () => {
  it.live("saves a write from the server's own origin to proposals.json", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const { home, url } = yield* served;

      const sent = yield* put(url, ownOrigin(url), moveBody(0, 4));

      assert.strictEqual(sent.status, 200, sent.body);
      const saved = yield* fs.readFileString(homeAt(home).proposalsFile);

      const savedProposals = yield* decodeProposals(saved);
      assert.deepStrictEqual(savedProposals, {
        format: 1,
        layout: [pageAt(4)],
        revision: 1,
      });
    }).pipe(Effect.provide(NodeServices.layer))
  );

  it.live(
    "refuses a write from another origin, with no Origin, or with Origin: null",
    () =>
      Effect.gen(function* () {
        const { home, url } = yield* served;
        const json = { "content-type": "application/json" };

        const refused = [
          ["another site", { ...json, origin: "http://attacker.example.test" }],
          ["another port", { ...json, origin: "http://127.0.0.1:1" }],
          ["no Origin", json],
          ["Origin: null", { ...json, origin: "null" }],
        ] as const;

        for (const [why, headers] of refused) {
          const sent = yield* assertRefused(
            home,
            403,
            put(url, headers, moveBody(0, 4))
          );

          assert.include(sent.body, "Writes must come from a page", why);
        }
      })
  );

  it.live(
    "takes Sec-Fetch-Site: same-origin in place of an Origin, and refuses cross-site",
    () =>
      Effect.gen(function* () {
        const { home, url } = yield* served;
        const json = { "content-type": "application/json" };

        yield* assertRefused(
          home,
          403,
          put(url, { ...json, "sec-fetch-site": "cross-site" }, moveBody(0, 4))
        );
        yield* assertRefused(
          home,
          403,
          put(url, { ...json, "sec-fetch-site": "same-site" }, moveBody(0, 4))
        );

        const sent = yield* put(
          url,
          { ...json, "sec-fetch-site": "same-origin" },
          moveBody(0, 4)
        );

        assert.strictEqual(sent.status, 200, sent.body);
      })
  );

  it.live(
    "matches the Origin to the Host, port included, whatever the scheme",
    () =>
      Effect.gen(function* () {
        const { home, url } = yield* servedWith([
          "--allow-host",
          "map.example.test",
        ]);

        yield* assertRefused(
          home,
          403,
          put(url, asProxied("http://map.example.test:9999"), moveBody(0, 4))
        );
        yield* assertRefused(
          home,
          403,
          put(url, asProxied("https://other.example.test"), moveBody(0, 4))
        );

        const sent = yield* put(
          url,
          asProxied("https://map.example.test"),
          moveBody(0, 4)
        );

        assert.strictEqual(sent.status, 200, sent.body);
      })
  );

  it.live("refuses a form-encoded write", () =>
    Effect.gen(function* () {
      const { home, url } = yield* served;

      yield* assertRefused(
        home,
        415,
        put(
          url,
          {
            "content-type": "application/x-www-form-urlencoded",
            origin: url,
          },
          Effect.succeed("baseFileRevision=0&layout=[]")
        )
      );
      yield* assertRefused(
        home,
        415,
        put(url, { "content-type": "text/plain", origin: url }, moveBody(0, 4))
      );
    })
  );

  it.live("refuses a body over 256 KB", () =>
    Effect.gen(function* () {
      const { home, url } = yield* served;
      const padding = Str.repeat(300 * 1024)(" ");
      const body = `${yield* moveBody(0, 4)}${padding}`;

      yield* assertRefused(
        home,
        413,
        put(url, ownOrigin(url), Effect.succeed(body))
      );
    })
  );

  it.live("refuses a chunked body over 256 KB that gives no length", () =>
    Effect.gen(function* () {
      const { home, url } = yield* served;

      yield* assertRefused(home, 413, putChunked(url, ownOrigin(url), 6));
    })
  );

  it.live("refuses a body that doesn't match the schema", () =>
    Effect.gen(function* () {
      const { home, url } = yield* served;

      for (const body of [
        "{ not json",
        yield* toJson({ baseFileRevision: 0 }),
        yield* moveBody(0, 0.3),
        yield* toJson({ baseFileRevision: 0, file: "../data.mjs", layout: [] }),
      ]) {
        yield* assertRefused(
          home,
          400,
          put(url, ownOrigin(url), Effect.succeed(body))
        );
      }
    })
  );

  it.live(
    "refuses a write based on a stale revision, and sends the current file",
    () =>
      Effect.gen(function* () {
        const { home, url } = yield* served;

        assert.strictEqual(
          (yield* put(url, ownOrigin(url), moveBody(0, 4))).status,
          200
        );

        const stale = yield* assertRefused(
          home,
          409,
          put(url, ownOrigin(url), moveBody(0, 12))
        );

        const answer = yield* decodeStale(stale.body);

        assert.deepStrictEqual(answer.proposals, {
          format: 1,
          layout: [pageAt(4)],
          revision: 1,
        });
      })
  );

  it.live(
    "refuses a layout change marked as the agent's, and writes nothing",
    () =>
      Effect.gen(function* () {
        const { home, url } = yield* served;

        const forged = yield* toJson({
          baseFileRevision: 0,
          layout: [{ ...pageAt(4), by: "agent" }],
        });

        const refused = yield* assertRefused(
          home,
          422,
          put(url, ownOrigin(url), Effect.succeed(forged))
        );

        assert.include(refused.body, "Only the CLI can make the agent's");
      })
  );

  it.live(
    "refuses an agent's change sent back as the engineer's under the same id, and writes nothing",
    () =>
      Effect.gen(function* () {
        const pending = yield* Schema.encodeEffect(
          Schema.fromJsonString(Proposals)
        )({ format: 1, layout: [{ ...pageAt(4), by: "agent" }], revision: 1 });

        const { home, url } = yield* serveReviewMap(
          { [mapKeys("review").proposalsFile]: `${pending}\n` },
          []
        );

        const sentBack = toJson({ baseFileRevision: 1, layout: [pageAt(4)] });

        const refused = yield* assertRefused(
          home,
          422,
          put(url, ownOrigin(url), sentBack)
        );

        assert.include(refused.body, "cannot change who made a change");
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.live(
    "keeps an agent's change as the agent's when the page saves another beside it",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;

        const pending = yield* Schema.encodeEffect(
          Schema.fromJsonString(Proposals)
        )({ format: 1, layout: [{ ...pageAt(4), by: "agent" }], revision: 1 });

        const { home, url } = yield* serveReviewMap(
          { [mapKeys("review").proposalsFile]: `${pending}\n` },
          []
        );

        const beside: LayoutChange = {
          by: "engineer",
          id: "m2",
          kind: "move",
          moves: [
            {
              position: { x: 0, y: 8 },
              target: { id: "engineer", kind: "structure" },
            },
          ],
        };

        const sent = yield* put(
          url,
          ownOrigin(url),
          toJson({
            baseFileRevision: 1,
            layout: [{ ...pageAt(4), by: "agent" }, beside],
          })
        );

        assert.strictEqual(sent.status, 200, sent.body);

        const text = yield* fs.readFileString(homeAt(home).proposalsFile);
        const saved = yield* decodeProposals(text);

        assert.deepStrictEqual(
          Arr.map(saved.layout, ({ by, id }) => `${id} ${by}`),
          ["m1 agent", "m2 engineer"]
        );
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.live(
    "refuses an engineer change on a structure an agent change holds, and writes nothing",
    () =>
      Effect.gen(function* () {
        const agents: LayoutChange = {
          ...pageAt(4),
          by: "agent",
          reason: "Tidy",
        };

        const pending = yield* Schema.encodeEffect(
          Schema.fromJsonString(Proposals)
        )({ format: 1, layout: [agents], revision: 1 });

        const { home, url } = yield* serveReviewMap(
          { [mapKeys("review").proposalsFile]: `${pending}\n` },
          []
        );

        const beside = yield* toJson({
          baseFileRevision: 1,
          layout: [agents, { ...pageAt(6), id: "m2" }],
        });

        const refused = yield* assertRefused(
          home,
          422,
          put(url, ownOrigin(url), Effect.succeed(beside))
        );

        assert.include(
          refused.body,
          String.raw`The engineer has a pending move of \"page\" (change m2).`
        );
      })
  );

  it.live("refuses a move onto another footprint", () =>
    Effect.gen(function* () {
      const { home, url } = yield* served;

      const onServer = toJson({
        baseFileRevision: 0,
        layout: [pageAt(8, 0)],
      });

      const refused = yield* assertRefused(
        home,
        422,
        put(url, ownOrigin(url), onServer)
      );

      assert.include(refused.body, String.raw`would overlap \"server\"`);
    })
  );

  it.live(
    "doesn't rewrite SYSTEM.md or the read-only page for a pending change",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { home, url } = yield* served;

        const outputs = Arr.map(["SYSTEM.md", "review.html"], (name) =>
          path.join(path.dirname(home), name)
        );

        const before = yield* Effect.forEach(
          outputs,
          (file) => fs.stat(file).pipe(Effect.map((info) => info.mtime)),
          { concurrency: 1 }
        );

        const sent = yield* put(url, ownOrigin(url), moveBody(0, 4));

        assert.strictEqual(sent.status, 200, sent.body);
        yield* Effect.sleep("1 second");

        const after = yield* Effect.forEach(
          outputs,
          (file) => fs.stat(file).pipe(Effect.map((info) => info.mtime)),
          { concurrency: 1 }
        );

        assert.deepStrictEqual(after, before);
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.live(
    "keeps both writes when the layout command and a page write at once",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { home, url } = yield* served;

        const [moved, written] = yield* Effect.all(
          [
            runCli(home, ["layout", home, "server", "--x", "10"]),
            put(url, ownOrigin(url), moveBody(0, 4)),
          ],
          { concurrency: "unbounded" }
        );

        assert.strictEqual(moved.exitCode, 0, moved.stderr);
        assert.strictEqual(written.status, 200, written.body);

        const layout = yield* fs.readFileString(homeAt(home).layoutFile);

        const proposals = yield* fs.readFileString(homeAt(home).proposalsFile);

        assert.include(layout, '"server": {');
        assert.match(layout, /"server":\s*\{\s*"x": 10,/u);
        assert.deepStrictEqual((yield* decodeProposals(proposals)).layout, [
          pageAt(4),
        ]);
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.live(
    "tells open pages about each write, in the order they were made",
    () =>
      Effect.gen(function* () {
        const { url } = yield* served;
        const open = yield* Latch.make();

        const response = yield* HttpClient.HttpClient.use((client) =>
          client.execute(HttpClientRequest.get(new URL("/api/events", url)))
        ).pipe(Effect.orDie);

        const seen = yield* response.stream.pipe(
          Stream.decodeText(),
          Stream.splitLines,
          Stream.filter(Str.startsWith("data:")),
          Stream.mapEffect((line) =>
            decodeEvent(Str.trim(Str.slice("data:".length)(line)))
          ),
          Stream.flatMap((event) =>
            ServerEvent.match(event, {
              Connected: () => Stream.empty,
              Heartbeat: () => Stream.empty,
              HistoryUpdated: () => Stream.empty,
              MapRejected: () => Stream.empty,
              MapUpdated: ({ state }) => Stream.make(pageXOf(state)),
              PendingUpdated: () => Stream.empty,
            })
          ),
          Stream.tap(() => open.open),
          Stream.changes,
          Stream.takeUntil((x) => x === 6),
          Stream.runCollect,
          Effect.timeout("10 seconds"),
          Effect.forkChild
        );

        yield* open.await;

        const first = yield* put(url, ownOrigin(url), moveBody(0, 4));
        const second = yield* put(url, ownOrigin(url), moveBody(1, 6));

        assert.strictEqual(first.status, 200, first.body);
        assert.strictEqual(second.status, 200, second.body);
        const revisionsSeen = yield* Fiber.join(seen);
        assert.deepStrictEqual(revisionsSeen, [0, 4, 6]);
      }).pipe(
        Effect.scoped,
        Effect.orDie,
        Effect.provide(NodeHttpClient.layerNodeHttp)
      )
  );

  it.live(
    "tells open pages about a pending-layout write before the next write takes the lock",
    () =>
      Effect.gen(function* () {
        const fullMap_1 = yield* fullMap;
        const root = yield* makeHome(fullMap_1);
        const paths = mapIn(root, "review");
        const { data } = yield* loadMap({ command: "test", paths });
        const told = yield* Ref.make<ReadonlyArray<string>>([]);

        const writeAt = (baseFileRevision: number, x: number, name: string) =>
          writePendingLayout(
            paths,
            {
              data,
              hops: data.hops,
              write: { baseFileRevision, layout: [pageAt(x)] },
            },
            () => tellAfterDelay(told, name)
          );

        const first = yield* Effect.forkChild(writeAt(0, 4, "A"));

        yield* lockTaken(paths);

        const second = yield* Effect.forkChild(writeAt(1, 6, "B"));

        yield* Fiber.join(first);
        yield* Fiber.join(second);

        const value_1 = yield* Ref.get(told);
        assert.deepStrictEqual(value_1, ["A", "B"]);
      }).pipe(Effect.scoped, Effect.provide(gitServices)),
    30_000
  );

  it.live(
    "tells open pages about an accept before the next accept takes the lock",
    () =>
      Effect.gen(function* () {
        const fullMap_1 = yield* fullMap;
        const root = yield* makeHome(fullMap_1);
        const paths = mapIn(root, "review");
        const { data } = yield* loadMap({ command: "test", paths });
        const told = yield* Ref.make<ReadonlyArray<string>>([]);

        yield* writePendingLayout(
          paths,
          {
            data,
            hops: data.hops,
            write: {
              baseFileRevision: 0,
              layout: [pageAt(4), moveOf("m2", "engineer", { x: 0, y: 4 })],
            },
          },
          () => Effect.void
        );

        const acceptAt = (baseFileRevision: number, id: string, name: string) =>
          acceptPendingLayout(
            paths,
            { baseFileRevision, changeIds: [id] },
            () => tellAfterDelay(told, name)
          );

        const first = yield* Effect.forkChild(acceptAt(1, "m1", "A"));

        yield* lockTaken(paths);

        const second = yield* Effect.forkChild(acceptAt(2, "m2", "B"));

        yield* Fiber.join(first);
        yield* Fiber.join(second);

        const value_1 = yield* Ref.get(told);
        assert.deepStrictEqual(value_1, ["A", "B"]);
      }).pipe(Effect.scoped, Effect.provide(gitServices)),
    30_000
  );

  it.live(
    "names proposals.json when proposals.json and layout.json are both unreadable",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { home, url } = yield* served;
        const paths = homeAt(home);

        yield* fs.writeFileString(paths.proposalsFile, "{ not json");
        yield* fs.writeFileString(paths.layoutFile, "{ not json");

        const sent = yield* put(url, ownOrigin(url), moveBody(0, 4));

        assert.strictEqual(sent.status, 409, sent.body);

        const { problems } = yield* decodeUnreadable(sent.body);

        assert.deepStrictEqual(
          Arr.map(problems, ({ file }) => file),
          ["proposals.json"]
        );
      }).pipe(Effect.provide(NodeServices.layer))
  );

  it.live(
    "serves the accepted map when proposals.json is broken, and won't write over it",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const map = yield* fullMap;

        const root = yield* makeHome({
          ...map,
          [mapKeys("review").proposalsFile]: "{ not json",
        });

        const { home } = mapIn(root, "review");
        const serve = yield* startServe(home, ["--port", "0"]);
        const state = yield* getState(serve.url);

        assert.strictEqual(state.system, "review");
        assert.deepStrictEqual(state.proposals?.layout, []);
        assert.include(serve.output.stderr, "proposals.json");

        const sent = yield* put(
          serve.url,
          ownOrigin(serve.url),
          moveBody(0, 4)
        );

        assert.strictEqual(sent.status, 409, sent.body);

        const proposalsText = yield* fs.readFileString(
          homeAt(home).proposalsFile
        );

        assert.strictEqual(proposalsText, "{ not json");
      }).pipe(Effect.provide(NodeServices.layer))
  );
});
