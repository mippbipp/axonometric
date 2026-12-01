import { useEditSwitch } from "./edit-context.ts";
import { useHopDraft } from "./hop-draft-context.ts";
import { useNewGroupForm } from "./new-group-context.ts";
import { useNoteTool } from "./note-tool-context.ts";
import { usePageKey } from "./page-key.ts";
import { usePlacing } from "./place-context.ts";
import { useSelection } from "./selection-context.ts";

export const editKey = "e";

export const useSwitchEdit = () => {
  const edit = useEditSwitch();
  const placing = usePlacing();
  const newGroup = useNewGroupForm();
  const drafting = useHopDraft();
  const tool = useNoteTool();
  const { clearMultiSelection } = useSelection();

  return (on: boolean) => {
    if (!on) {
      placing?.setOpen(false);
      newGroup?.setOpen(false);
      drafting?.cancel();
      tool?.arm(false);
      clearMultiSelection();
    }

    edit?.set(on);
  };
};

export const useEditToggleKey = () => {
  const edit = useEditSwitch();
  const switchEdit = useSwitchEdit();

  usePageKey(editKey, () => switchEdit(edit?.on !== true), {
    when: () => edit !== null,
  });
};
