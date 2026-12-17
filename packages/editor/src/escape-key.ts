import { useChangePreview } from "./drag-preview-context.ts";
import { isTyping } from "./engineer-busy.ts";
import { useHopDraft } from "./hop-draft-context.ts";
import { useNoteTool } from "./note-tool-context.ts";
import { usePageKey } from "./page-key.ts";
import { useSelection } from "./selection-context.ts";

type Step = readonly [open: boolean, letGo: () => void];

const firstOpen = (steps: ReadonlyArray<Step>) =>
  steps.find(([open]) => open)?.[1];

const openTooltip = () => document.querySelector('[role="tooltip"][data-open]');

const tooltipOpen = () => openTooltip() !== null;

const openTooltipOrPage = () => openTooltip() ?? document.body;

export const useEscapeKey = () => {
  const drafting = useHopDraft();
  const preview = useChangePreview();
  const tool = useNoteTool();
  const {
    clearMultiSelection,
    comeOut,
    inside,
    multiSelection,
    select,
    selected,
    selectedGroup,
    selectedHop,
    selectGroup,
    selectHop,
  } = useSelection();

  const drawing = drafting !== null && drafting.draft !== null;

  const firstStep = () =>
    firstOpen([
      [tool?.armed === true, () => tool?.arm(false)],
      [tool !== null && tool.spot !== null, () => tool?.pick(null)],
    ]) ??
    // The drafting Escape outranks an open tooltip. It leaves the steps
    // below to the Escapes after the tooltip has closed.
    (tooltipOpen()
      ? undefined
      : firstOpen([
          [multiSelection.size > 0, clearMultiSelection],
          [selectedHop !== null, () => selectHop(null)],
          [selectedGroup !== null, () => selectGroup(null)],
          [inside !== null, comeOut],
          [selected !== null, () => select(null)],
        ]));

  usePageKey(
    "escape",
    () => {
      preview?.clear();
      drafting?.cancel();

      if (!isTyping(document.activeElement)) {
        firstStep()?.();
      }
    },
    { allowInInput: true, layer: openTooltipOrPage, when: () => drawing }
  );
  usePageKey("escape", () => firstStep()?.(), {
    when: () => !drawing && firstStep() !== undefined,
  });
};
