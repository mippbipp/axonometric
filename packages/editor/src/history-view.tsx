import {
  compareMarks,
  describeDifferences,
  diffMaps,
  ghostedMap,
} from "@axonometric/contracts";
import type { CompareMarks, MapState } from "@axonometric/contracts";
import { useMemo, useState } from "react";
import type { ReactNode } from "react";

import type { HistoryPanel } from "./history-context.ts";
import { useOpenedRevision } from "./opened-revision.ts";
import type { RestoreReport } from "./restore-dialog.tsx";
import { RevisionBanner } from "./revision-banner.tsx";
import type { ServedView, ServedStore } from "./served-store.ts";

export interface HistoryViewState {
  readonly banner: ReactNode;
  readonly drawn: MapState;
  readonly handleCloseReport: () => void;
  readonly marks: CompareMarks | null;
  readonly panel: HistoryPanel;
  readonly past: boolean;
  readonly report: RestoreReport | null;
}

export const useHistoryView = ({
  proposed,
  store,
  view,
}: {
  readonly proposed: MapState;
  readonly store: ServedStore;
  readonly view: ServedView;
}): HistoryViewState => {
  const { close, open, opened } = useOpenedRevision(store.loadRevision);
  const [comparing, setComparing] = useState(false);
  const [report, setReport] = useState<RestoreReport | null>(null);
  const past = opened?.status === "ready" ? opened.saved : null;
  const { state } = view;

  const diff = useMemo(
    () =>
      past === null
        ? null
        : diffMaps(state, { data: past.data, layout: past.layout }),
    [state, past]
  );

  const lines = useMemo(
    () =>
      past === null || diff === null
        ? null
        : describeDifferences({
            current: state.data,
            diff,
            revision: past.data,
            revisionName: `revision ${past.revision}`,
          }),
    [diff, state.data, past]
  );

  const marks = useMemo(
    () => (diff === null || !comparing ? null : compareMarks(diff)),
    [diff, comparing]
  );

  const drawn = useMemo((): MapState => {
    if (past === null || diff === null) {
      return proposed;
    }

    const base = { ...state, data: past.data, layout: past.layout };

    if (!comparing) {
      return base;
    }

    const { data, layout } = ghostedMap({
      current: state,
      diff,
      revision: base,
    });

    return { ...base, data, layout };
  }, [past, diff, comparing, proposed, state]);

  const panel = useMemo(
    (): HistoryPanel => ({
      differences: comparing ? lines : null,
      entries: view.history,
      failure: opened?.status === "failed" ? opened.message : null,
      loading: opened?.status === "loading",
      open,
      opened: opened?.revision ?? null,
      pendingCount: view.pending.length,
    }),
    [view.history, view.pending.length, opened, open, comparing, lines]
  );

  const back = () => {
    close();
    setComparing(false);
  };

  const restore = () => {
    if (past === null || lines === null) {
      return;
    }

    const refusal = store.restore({ data: past.data, layout: past.layout });

    setReport({
      meaning: lines.meaning,
      refusal,
      restored: refusal === undefined ? lines.layout : [],
      revision: past.revision,
      routes: lines.routes,
    });

    if (refusal === undefined) {
      back();
    }
  };

  const banner =
    past === null || lines === null ? null : (
      <RevisionBanner
        canRestore={!view.stopped}
        comparing={comparing}
        differences={{
          layout: lines.layout.length,
          meaning: lines.meaning.length,
        }}
        message={past.message}
        onBack={back}
        onCompare={() => {
          setComparing((now) => !now);
        }}
        onRestore={restore}
        revision={past.revision}
        savedAt={past.savedAt}
      />
    );

  return {
    banner,
    drawn,
    handleCloseReport: () => {
      setReport(null);
    },
    marks,
    panel,
    past: past !== null,
    report,
  };
};
