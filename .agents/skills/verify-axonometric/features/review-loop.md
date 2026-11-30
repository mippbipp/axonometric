# Review loop

The engineer presses Ready for review. The page freezes the pending items into a numbered batch and shows a prompt for the agent. The agent reads the batch with `axonometric review`, gives each item a verdict, and commits. The open page then updates by itself.

## Sub-features

- `ready-button` shows `Ready for review · N` only while something is pending.
- `freeze-dialog` freezes the batch and opens a dialog titled `Batch N is ready for your agent` with the prompt.
- `cli-review` prints the oldest uncommitted batch.
- `cli-verdict` records `accepted`, `changed` or `rejected` with a reason.
- `cli-commit` applies the batch, rewrites `layout.json`, and tells open pages to update.
- `live-update` clears the pending marks on the open page without a reload.

## How to get to it (user POV)

- On the page, choose `Ready for review · N` in the header.
- In a terminal, run `node packages/cli/dist/bin.mjs review|verdict|commit "$HOME_DIR"`, which is how the copied prompt tells the agent to proceed.

## Driving it with agent-browser

Preconditions:

- A launch that passes doctor, with one pending resize of `updater` made as in [Edit the layout](./edit-layout.md).

- **Freeze.** Run `click '[data-ready-for-review]'`, then `wait --text "is ready for your agent"`. `snapshot -c -s '[role=dialog]'` shows the heading `Batch 1 is ready for your agent` and a prompt starting `Use the axonometric skill to review batch 1 of the map in <HOME_DIR>`.
- **Review.** Run `node packages/cli/dist/bin.mjs review "$HOME_DIR"`. Exit code 0. The output has `Batch 1`, `1 item, 1 without a verdict`, and a line `<item>  resize  "Flake updater" (updater)` with before `{"w":2,"d":2}` and after `{"w":2.5,"d":2}`. Copy the 12-character item id.
- **Verdict.** Run `node packages/cli/dist/bin.mjs verdict "$HOME_DIR" <item> accepted --reason "verify run"`. Exit code 0, and the output starts with `Recorded accepted on <item>`.
- **Commit.** Run `node packages/cli/dist/bin.mjs commit "$HOME_DIR"`. Exit code 0, and the output is `Committed batch 1 as revision 1: 1 accepted, 0 changed, 0 rejected.` `$HOME_DIR/layout.json` now has `"w": 2.5` for `updater`.
- **Live update.** Press `Escape` to close the dialog. Without reloading, `eval` of `[data-structure=updater]`'s `dataset.pending` returns `"false"`, and the tab reads `PENDING · 0`.

## Gotchas

- The dialog stays open over the page after the commit, so close it before reading the page.
- `wait 'role=dialog'` timed out although the dialog was open. Wait on its text.
- The page may not be able to write to the clipboard in an automated browser. The dialog then says so and shows the prompt for copying by hand. Both outcomes are correct.
- The agent's own layout changes stay open when a batch freezes. Only the engineer's changes go into the batch.
