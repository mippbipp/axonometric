import {
  agentChangeRefusal,
  agentHeldWriteRefusal,
  authorChangeRefusal,
  frozenWriteRefusal,
  layoutUnderProposals,
  LayoutChangeRefused,
  layoutRefusal,
  MapFilesUnreadable,
  maxWriteBytes,
  openItems,
  StaleProposals,
} from "@axonometric/contracts";
import type {
  HopEnds,
  LayoutChange,
  MapData,
  PendingLayoutWrite,
  Proposals,
} from "@axonometric/contracts";
import { WriteGuard } from "@axonometric/contracts/api";
import {
  Array as Arr,
  Effect,
  Layer,
  Option,
  Result,
  String as Str,
} from "effect";
import { HttpServerRequest, HttpServerResponse } from "effect/http";

import type { HomePaths } from "./home-paths.ts";
import { withLock } from "./lock.ts";
import type { MapLock } from "./lock.ts";
import { encodeProposals, loadLayout, loadProposals } from "./map-files.ts";
import { writeAll } from "./write-files.ts";

const reject = (status: number, message: string) =>
  Effect.succeed(
    HttpServerResponse.text(`${message}\n`, {
      headers: { connection: "close" },
      status,
    })
  );

const mediaType = (header: string | undefined) =>
  Str.toLowerCase(Str.trim(Str.split(header ?? "", ";")[0] ?? ""));

/**
 * The URL of an Origin header, or nothing when it isn't an http or https
 * origin. Browsers send `null` from sandboxed frames and files.
 */
const originUrl = (origin: string) =>
  Option.filter(
    Option.liftThrowable(() => new URL(origin))(),
    (url) => url.protocol === "http:" || url.protocol === "https:"
  );

/**
 * Whether a write came from a page the server itself served: its Origin
 * names the host and port the request is addressed to. The Host check has
 * already allowed that name, and a page on another site, or on another port
 * of this one, names a different one. The scheme is ignored, because a
 * reverse proxy that ends TLS turns https into http.
 *
 * Browsers send Origin on every cross-site write. Without it,
 * `Sec-Fetch-Site: same-origin` vouches for the request instead. A request
 * with neither, such as from curl, is refused.
 */
const fromOwnOrigin = (request: HttpServerRequest.HttpServerRequest) => {
  const { host, origin } = request.headers;

  if (origin === undefined) {
    return request.headers["sec-fetch-site"] === "same-origin";
  }

  return Option.match(originUrl(origin), {
    onNone: () => false,
    onSome: (url) => url.host === Str.toLowerCase(Str.trim(host ?? "")),
  });
};

const declaredTooLarge = (header: string | undefined) =>
  header !== undefined && Number(header) > maxWriteBytes;

export const writeGuardLayer = Layer.succeed(WriteGuard, (httpEffect) =>
  Effect.flatMap(HttpServerRequest.HttpServerRequest, (request) => {
    if (!fromOwnOrigin(request)) {
      return reject(
        403,
        "Writes must come from a page this server served. Open the map at the URL serve printed."
      );
    }

    if (mediaType(request.headers["content-type"]) !== "application/json") {
      return reject(415, "Send the write as application/json.");
    }

    if (declaredTooLarge(request.headers["content-length"])) {
      return reject(
        413,
        `The body is over the limit of ${maxWriteBytes} bytes.`
      );
    }

    // The limit also stops a body that gives no length, or a false one,
    // as it's read.
    return httpEffect.pipe(
      Effect.provideService(
        HttpServerRequest.MaxBodySize,
        BigInt(maxWriteBytes)
      )
    );
  })
);

export const unreadable = <A>(
  loaded: Result.Result<A, MapFilesUnreadable["problems"]>
) =>
  Result.match(loaded, {
    onFailure: (problems) => Effect.fail(MapFilesUnreadable.make({ problems })),
    onSuccess: (value) => Effect.succeed(value),
  });

export const loadForWrite = Effect.fnUntraced(function* <
  A extends { readonly proposals: Proposals },
  E,
  R,
>(_lock: MapLock, baseFileRevision: number, load: Effect.Effect<A, E, R>) {
  const loaded = yield* load;

  if (baseFileRevision !== loaded.proposals.revision) {
    return yield* StaleProposals.make({ proposals: loaded.proposals });
  }

  return loaded;
});

export interface PendingWrite {
  readonly data: MapData;
  readonly hops: ReadonlyArray<HopEnds>;
  readonly write: PendingLayoutWrite;
}

const usedElsewhere = (
  current: Proposals,
  layout: ReadonlyArray<LayoutChange>
): Option.Option<string> => {
  const taken = new Set([
    ...Arr.flatMap(openItems(current), ({ id, kind }) =>
      kind === "layout" ? [] : [id]
    ),
    ...Arr.flatMap(current.batches ?? [], ({ items }) =>
      Arr.map(items, ({ id }) => id)
    ),
  ]);

  return Option.map(
    Arr.findFirst(layout, ({ id }) => taken.has(id)),
    ({ id }) =>
      `"${id}" is already an open item or an item in a batch, so it can't be a layout change too. Frozen items can't be edited while the agent reviews them.`
  );
};

export const writePendingLayout = Effect.fn("writePendingLayout")(function* (
  paths: HomePaths,
  { data, hops, write }: PendingWrite,
  written: (
    proposals: Proposals,
    discarded: ReadonlyArray<LayoutChange>
  ) => Effect.Effect<void>
) {
  /* oxlint-disable perfectionist/sort-objects -- Effect.all runs the fields in key order, which picks the error shown when both files fail */
  const readFiles = Effect.all(
    {
      proposals: Effect.flatMap(loadProposals(paths), unreadable),
      accepted: Effect.flatMap(loadLayout(paths), unreadable),
    },
    { concurrency: 1 }
  );
  /* oxlint-enable perfectionist/sort-objects */

  const lock = yield* withLock(paths, "serve");

  const { accepted, proposals: current } = yield* loadForWrite(
    lock,
    write.baseFileRevision,
    readFiles
  );

  const base = layoutUnderProposals({
    data,
    layout: accepted,
    proposals: current,
  });

  const listed = { after: write.layout, before: current.layout };

  const forged = Option.orElse(
    Option.orElse(agentChangeRefusal(listed), () =>
      authorChangeRefusal(listed)
    ),
    () => agentHeldWriteRefusal(listed)
  );

  if (Option.isSome(forged)) {
    return yield* LayoutChangeRefused.make({
      proposals: current,
      reason: forged.value,
    });
  }

  const refusal = Option.orElse(
    Option.orElse(usedElsewhere(current, write.layout), () =>
      frozenWriteRefusal({ after: write.layout, proposals: current })
    ),
    () =>
      layoutRefusal({
        accepted: base,
        after: write.layout,
        before: current.layout,
        hops,
      })
  );

  if (Option.isSome(refusal)) {
    return yield* LayoutChangeRefused.make({
      proposals: current,
      reason: refusal.value,
    });
  }

  const next: Proposals = {
    ...current,
    layout: write.layout,
    revision: current.revision + 1,
  };

  yield* writeAll(lock, [
    {
      content: yield* encodeProposals(next),
      file: paths.proposalsFile,
    },
  ]);

  yield* written(
    next,
    Arr.filter(
      current.layout,
      (change) =>
        change.by === "agent" &&
        !Arr.some(write.layout, ({ id }) => id === change.id)
    )
  );

  return next;
}, Effect.scoped);
