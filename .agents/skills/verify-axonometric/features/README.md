# axonometric verification map

This folder lists the user-facing features of the map page and the CLI's review loop, one file per feature. Read this index before driving, then follow the feature file for the area your change touches.

## Baseline preconditions

- Run `bun run build` after any source change. The server serves the built bundle.
- Launch with `.agents/skills/verify-axonometric/verify.sh launch` (fixture `flake-pipeline`) and keep `RUN`, `URL`, `HOME_DIR` and `EVIDENCE`.
- `verify.sh doctor "$RUN"` prints `ok: ... 'Flake update pipeline · axonometric'`.
- Use your own agent-browser session from `agent-browser session id --scope worktree --prefix verify`, written `$S` below.
- The `flake-pipeline` fixture has 8 chapters, structures such as `updater` ("Flake updater"), and questions `Q-U1` and `Q-U2` open on the Flake updater.
- Never drive a server this run didn't launch.

## Driving conventions

- Start each feature from a fresh launch unless the file says otherwise. Edits change the home folder.
- Prefer accessible names (`find role button click --name "..."`) and the editor's `data-*` attributes over coordinates.
- `focus` and `wait` take CSS selectors, not `role=` selectors.
- Read state with `eval` on `data-*` attributes and with the files in `$HOME_DIR`, not with screenshots.

## Proof and skip reporting

- Save a `snapshot -c` before and after each action to `$EVIDENCE/<feature>-<step>.txt`.
- An edit is proven only when the page shows it and `$HOME_DIR/proposals.json` holds it.
- A commit is proven only when `$HOME_DIR/layout.json` changed and the open page updated without a reload.
- CLI proof is the command, its stdout, stderr and exit code.
- Report an entry point you couldn't reach with the command you tried and the missing precondition. Don't report it as verified through another entry point.

## Feature entry contract

Each feature file starts with an H1 and a paragraph on what the engineer sees. Then come four H2 sections in this order: `Sub-features`, `How to get to it (user POV)`, `Driving it with agent-browser`, `Gotchas`.

## Features

- [Walk through chapters](./walkthrough.md) covers chapter navigation by key, button and rail, the Iso and Plan views, and zoom.
- [Edit the layout](./edit-layout.md) covers edit mode, a keyboard resize, the pending change, undo, and `proposals.json`.
- [Answer a question](./answer-question.md) covers the Questions tab, saving an answer, and its pending entry.
- [Review loop](./review-loop.md) covers Ready for review, `review`, `verdict` and `commit`, and the live page update.
- [Export](./export.md) covers the page's Export menu and `axonometric export`.
