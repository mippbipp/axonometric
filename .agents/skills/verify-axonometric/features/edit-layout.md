# Edit the layout

The engineer turns on Edit, then moves or resizes structures. A layout change applies on the page at once. It also becomes a pending change that the server saves to `proposals.json` until the agent reviews it. Undo and redo go through the server's edit history.

## Sub-features

- `edit-toggle` turns edit mode on and off with `e` or the `Edit` button.
- `resize-keyboard` resizes a selected structure from a focused corner handle with an arrow key.
- `drag-move` moves a structure by dragging it.
- `pending-mark` marks the structure as pending and counts it in the Pending tab.
- `undo-redo` takes the change back and puts it back.
- `pending-discard` drops a single change from the Pending tab.

## How to get to it (user POV)

- Choose `Edit` or press `e`. The toolbar gains `Undo`, `Redo`, `+ Structure`, `+ Group` and `Note`, and the tab list gains `FLOWS`.
- Click a structure, then use its corner handles (`Resize <name> from its <corner> corner`), or drag it.
- Open the `PENDING · N` tab for the list of changes.

## Driving it with agent-browser

Preconditions:

- A fresh launch of `flake-pipeline` that passes doctor, with the page open.
- `$HOME_DIR/proposals.json` does not exist yet.

- **Edit on.** Run `find role button click --name "Edit"`. `snapshot -i -c` shows `button "Undo" [disabled]` and `tab "FLOWS"`.
- **Select.** Run `find role button click --name "Chapter 8: The whole pipeline"`, then `click '[data-structure="updater"]'`. The snapshot lists four `Resize Flake updater from its ... corner` buttons.
- **Resize.** Run `focus '[aria-label="Resize Flake updater from its south-east corner"]'`, check that `eval 'document.activeElement.getAttribute("aria-label")'` names that handle, then `press ArrowRight`.
- **Pending on the page.** Run `wait '[data-structure="updater"][data-pending="true"]'`. The snapshot shows `button "Flake updater, pending change"`, `tab "PENDING · 1"` and an enabled `Undo`.
- **Pending on disk.** `cat "$HOME_DIR/proposals.json"` shows `"revision": 1` and one `layout` entry with `"kind": "resize"`, `"by": "engineer"`, target `updater` and footprint `{ "w": 2.5, "d": 2 }`.
- **Undo.** Run `find role button click --name "Undo"`, then `wait --fn 'document.querySelector("[data-structure=updater]")?.dataset.pending !== "true"'`. `proposals.json` now has `"revision": 2` and `"layout": []`.
- **Discard.** Resize again, open `PENDING · 1`, and run `find role button click --name "Discard the resize of Flake updater"`. The tab returns to `PENDING · 0`.

## Gotchas

- `focus 'role=button[name="..."]'` focused a different structure in testing. Use the `aria-label` CSS selector and check `document.activeElement`.
- The resize handles appear only for a selected structure in edit mode.
- Each write raises the `revision` in `proposals.json`, so compare entries, not the whole file.
- Moving onto another structure's footprint is refused. Pick an empty direction when you drag.
