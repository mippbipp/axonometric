import type { ItemStatus } from "@axonometric/contracts";

import { VerdictBadge } from "./review-list.tsx";

export function ItemStatusLine({ status }: { readonly status: ItemStatus }) {
  if (status.state === "open") {
    return (
      <span className="text-xs opacity-70">
        Open. It goes in the next batch.
      </span>
    );
  }

  if (status.state === "frozen") {
    return (
      <span className="text-xs opacity-70">
        In batch {status.batch}, waiting for the agent.
      </span>
    );
  }

  return <VerdictBadge batch={status.batch} verdict={status.verdict} />;
}
