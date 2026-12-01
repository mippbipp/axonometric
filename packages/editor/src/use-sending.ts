import { Option, Result } from "effect";
import { useState } from "react";

import type { ReviewOutcome } from "./served-store.ts";

export const useSending = () => {
  const [failure, setFailure] = useState<string | undefined>();
  const [sending, setSending] = useState(false);

  return {
    clear: () => {
      setFailure(undefined);
    },
    failure,
    refuse: setFailure,
    run: <A>(
      send: (done: (outcome: ReviewOutcome<A>) => void) => void,
      onSent?: (value: A) => void
    ) => {
      setFailure(undefined);
      setSending(true);
      send((outcome) => {
        setSending(false);
        setFailure(Option.getOrUndefined(Result.getFailure(outcome)));

        if (Result.isSuccess(outcome)) {
          onSent?.(outcome.success);
        }
      });
    },
    sending,
  };
};
