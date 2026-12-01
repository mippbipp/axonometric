import type { ChangeId } from "@axonometric/contracts";
import { Button } from "@axonometric/ui/components/button";
import { Option, Result } from "effect";
import { useState } from "react";

import { uiControlClass } from "./control-class.ts";
import type { ReviewDone } from "./served-store.ts";

export function DeletionNotice({
  canWrite,
  discard,
  open,
}: {
  readonly canWrite: boolean;
  readonly discard: (id: ChangeId, done: ReviewDone<ChangeId>) => void;
  readonly open: ChangeId | undefined;
}) {
  const [failure, setFailure] = useState<string | undefined>();

  return (
    <div
      className="border-refused flex flex-col gap-1.5 border-l-2 pl-2 text-xs"
      data-deleting
    >
      <p>
        Proposed for deletion. It stays on the map, crossed out, until the agent
        has reviewed it.
      </p>
      {open === undefined ? (
        <p className="opacity-80" data-deletion-waiting>
          Waiting on the agent: the deletion is in a batch, so nothing here can
          change until the agent commits.
        </p>
      ) : (
        <Button
          className={`${uiControlClass} self-start`}
          data-withdraw-deletion
          disabled={!canWrite}
          onClick={() => {
            discard(open, (outcome) => {
              setFailure(Option.getOrUndefined(Result.getFailure(outcome)));
            });
          }}
        >
          Withdraw deletion
        </Button>
      )}
      {failure === undefined ? null : (
        <p className="border-refused border-l-2 pl-2" data-withdraw-failure>
          {failure}
        </p>
      )}
    </div>
  );
}
