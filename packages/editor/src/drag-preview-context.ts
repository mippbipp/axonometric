import type { DraggedProblem, LayoutChange } from "@axonometric/contracts";
import { createContext, use } from "react";

export interface DragPreviewInput {
  readonly changes: ReadonlyArray<LayoutChange>;
  readonly refusal?: string | undefined;
}

export interface ChangePreviewInput {
  readonly problems: ReadonlyArray<DraggedProblem>;
  readonly refusal?: string | undefined;
}

export interface ChangePreview {
  readonly clear: () => void;
  readonly show: (change: ChangePreviewInput) => void;
}

export interface DragPreview {
  readonly clear: () => void;
  readonly show: (drag: DragPreviewInput) => void;
}

export interface DragReport {
  readonly complete?: boolean;
  readonly problems: ReadonlyArray<DraggedProblem>;
  readonly refusal: string | undefined;
  readonly source: "drag" | "change";
}

export const ChangePreviewContext = createContext<ChangePreview | null>(null);

export const useChangePreview = (): ChangePreview | null =>
  use(ChangePreviewContext);

export const PreviewContext = createContext<DragPreview | null>(null);

export const nothingReported: DragReport = {
  problems: [],
  refusal: undefined,
  source: "drag",
};

export const ReportContext = createContext<DragReport>(nothingReported);

export const useDragPreview = (): DragPreview | null => use(PreviewContext);

export const useDragReport = (): DragReport => use(ReportContext);
