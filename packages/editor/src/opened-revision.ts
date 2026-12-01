import type { Revision } from "@axonometric/contracts";
import { Effect, Fiber } from "effect";
import type { Fiber as FiberType } from "effect";
import { FetchHttpClient } from "effect/http";
import type { HttpClient } from "effect/http";
import { useCallback, useEffect, useRef, useState } from "react";

import type { LoadedRevision } from "./history-client.ts";

export type Opened =
  | { readonly revision: number; readonly status: "loading" }
  | {
      readonly message: string;
      readonly revision: number;
      readonly status: "failed";
    }
  | {
      readonly revision: number;
      readonly saved: Revision;
      readonly status: "ready";
    };

export const useOpenedRevision = (
  read: (
    n: number
  ) => Effect.Effect<LoadedRevision, never, HttpClient.HttpClient>
) => {
  const [opened, setOpened] = useState<Opened | null>(null);
  const reading = useRef<FiberType.Fiber<void> | undefined>(undefined);

  const stop = useCallback(() => {
    const fiber = reading.current;

    reading.current = undefined;

    if (fiber !== undefined) {
      Effect.runFork(Fiber.interrupt(fiber));
    }
  }, []);

  const open = useCallback(
    (revision: number) => {
      stop();
      setOpened({ revision, status: "loading" });

      reading.current = Effect.runFork(
        read(revision).pipe(
          Effect.tap((loaded) =>
            Effect.sync(() => {
              setOpened(
                loaded.ok
                  ? { revision, saved: loaded.revision, status: "ready" }
                  : { message: loaded.message, revision, status: "failed" }
              );
            })
          ),
          Effect.asVoid,
          Effect.provide(FetchHttpClient.layer)
        )
      );
    },
    [read, stop]
  );

  const close = useCallback(() => {
    stop();
    setOpened(null);
  }, [stop]);

  useEffect(() => stop, [stop]);

  return { close, open, opened };
};
