import type { DifferenceLine } from "@axonometric/contracts";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@axonometric/ui/components/dialog";
import { Array as Arr } from "effect";

import { controlClass } from "./control-class.ts";

export interface RestoreReport {
  readonly meaning: ReadonlyArray<DifferenceLine>;
  readonly refusal: string | undefined;
  readonly restored: ReadonlyArray<DifferenceLine>;
  readonly revision: number;
  readonly routes: ReadonlyArray<DifferenceLine>;
}

const afterClose = (revision: number) => (): HTMLElement | null =>
  document.querySelector<HTMLElement>(
    `[data-history-list] [data-revision="${revision}"]`
  ) ?? document.querySelector<HTMLElement>('[role="tab"][data-tab="history"]');

const restoredText = (count: number) =>
  count === 1
    ? "1 layout difference is now a pending change. Review it in the Pending tab, or undo it."
    : `${count} layout differences are now pending changes. Review them in the Pending tab, or undo them.`;

function Lines({
  lines,
  name,
}: {
  readonly lines: ReadonlyArray<DifferenceLine>;
  readonly name: string;
}) {
  return (
    <ul className="flex list-disc flex-col gap-1 pl-5" data-restore-list={name}>
      {Arr.map(lines, (line) => (
        <li key={line.key}>{line.text}</li>
      ))}
    </ul>
  );
}

export function RestoreDialog({
  onClose,
  report,
}: {
  readonly onClose: () => void;
  readonly report: RestoreReport;
}) {
  const { meaning, refusal, restored, revision, routes } = report;

  return (
    <Dialog
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
      open
    >
      <DialogBackdrop />
      <DialogContent
        className="border-ink bg-paper text-ink"
        data-restore-dialog
        finalFocus={afterClose(revision)}
      >
        <div className="flex flex-col gap-3">
          <DialogTitle className="tracking-widest uppercase">
            Restore revision {revision}
          </DialogTitle>
          {refusal === undefined ? (
            restored.length > 0 ? (
              <>
                <p data-restore-done>{restoredText(restored.length)}</p>
                <Lines lines={restored} name="layout" />
              </>
            ) : (
              <p data-restore-done>
                Revision {revision} has the same layout as the accepted map, so
                no layout changes were made.
              </p>
            )
          ) : (
            <p data-restore-refused role="alert">
              The layout wasn&apos;t restored: {refusal}
            </p>
          )}
          {meaning.length === 0 ? null : (
            <>
              <p data-restore-meaning>
                These differences change the map&apos;s meaning and can&apos;t
                be restored as layout changes:
              </p>
              <Lines lines={meaning} name="meaning" />
            </>
          )}
          {routes.length === 0 ? null : (
            <>
              <p data-restore-routes>
                These route overrides differ, and routes aren&apos;t pending
                changes yet:
              </p>
              <Lines lines={routes} name="routes" />
            </>
          )}
          <div className="flex justify-end">
            <DialogClose className={controlClass} data-control="close-restore">
              Close
            </DialogClose>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
