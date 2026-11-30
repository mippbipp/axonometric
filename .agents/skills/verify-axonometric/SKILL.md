---
name: verify-axonometric
description: Drive a real `axonometric serve` page in a browser and the axonometric CLI to prove a change to the editor, the server or the review loop works the way an engineer uses it. Use after changing packages/editor, packages/cli, packages/drawing or packages/ui, before claiming a UI or CLI behavior works.
---

# Verify axonometric

axonometric has two user surfaces. The primary one is the map page that `axonometric serve <home>` serves on `127.0.0.1`, where an engineer walks the chapters, switches views and edits. The other is the CLI an agent runs (`review`, `verdict`, `commit`, `export`, `status`). This skill starts an isolated server on a copy of a test fixture, drives the page with `agent-browser`, and checks the files the server writes.

Run every command from the repo root inside the dev shell. Prefix each with `nix develop -c`, or work in a shell where direnv has loaded `.envrc`. The shell provides Node 24, Bun, agent-browser and Chromium.

## Launch

1. Build the CLI bundle and the editor page. The server runs `packages/cli/dist/bin.mjs`, which embeds the built page, so a source change is invisible until you build.

   ```sh
   bun run build
   ```

2. Start a server on a fresh copy of a fixture. The default is `flake-pipeline`, an 8-chapter map with 2 open questions. Any folder in `packages/cli/test/fixtures/` with a `map/` inside works, for example `review`, `pipeline` or `shapes`.

   ```sh
   .agents/skills/verify-axonometric/verify.sh launch            # flake-pipeline
   .agents/skills/verify-axonometric/verify.sh launch review
   ```

   It prints `RUN=`, `URL=`, `HOME_DIR=` and `EVIDENCE=`. Keep all four. The server listens on a free port (`--port 0`), so several runs can exist side by side. Launch returns once `serve` has printed `Serving <home> at <url>`, which happens after the first build of the map, so the page is usable.

3. Pick your own agent-browser session. Never use the default session, which other agents share.

   ```sh
   agent-browser session id --scope worktree --prefix verify   # prints e.g. verify-ead5e44ab6db
   ```

   Pass `--session <that name>` on every agent-browser command below. The examples write it as `--session $S`.

## Doctor

Run this first, and again whenever something looks wrong:

```sh
.agents/skills/verify-axonometric/verify.sh doctor "$RUN"
```

It checks that our `serve` process is alive, that `axonometric status --json` for the home reports the same pid and URL, and that the URL returns a page titled `... · axonometric`. It prints the CLI version. It writes nothing. If it fails, run cleanup and launch again. Don't drive a server you didn't launch: the engineer's own `serve` on 5178 holds their real map.

## Drive

Open the page and read it:

```sh
agent-browser --session $S open "$URL"
agent-browser --session $S snapshot -i -c
```

The page title is `<Map title> · axonometric`. Stable handles, best first:

- **Accessible names.** `find role button click --name "Edit"`, `"Chapter 8: The whole pipeline"`, `"Zoom to fit"`, `"Undo"`, `"Ready for review · 1"`. Tabs are named `DETAILS`, `QUESTIONS · 2`, `PENDING · 0`, `HISTORY` (and `FLOWS` in edit mode). The view toggle is two radios, `Iso` and `Plan`.
- **Editor `data-*` attributes.** The page tests depend on these, so they are stable. `[data-walkthrough]` carries `data-chapter`, the current chapter's id from `data.mjs` (for example `c-pr` for chapter 2 of `flake-pipeline`, `c-all` for its last). `[data-structure="<id>"]` is a drawn structure, with `data-pending="true"` while it has a pending change and `data-selected`. `[role=tab][data-tab="pending"]`, `[data-ready-for-review]`, `[data-hop="<id>"]`, `[data-name-tag]`, `[data-history-list]`.
- **Keys.** `]` and `[` change chapter, `v` toggles Iso and Plan, `e` toggles Edit. Focus must be on the page, not in a text field.

To read state, prefer `eval` on data attributes over screenshots:

```sh
agent-browser --session $S eval 'document.querySelector("[data-walkthrough]").dataset.chapter'
```

agent-browser gotchas found in this repo:

- `focus` takes a CSS selector. Use `focus '[aria-label="Resize Flake updater from its south-east corner"]'`. The Playwright form `role=button[name="..."]` focused a different element, and `find ... focus` doesn't exist.
- `wait 'role=dialog'` timed out although the dialog was open. Wait on `--text` or a CSS selector, then snapshot.
- `wait --fn` takes a JS expression: `wait --fn 'document.querySelector("[data-structure=updater]")?.dataset.pending !== "true"'`.

The CLI side runs from the bundle against the run's home:

```sh
node packages/cli/dist/bin.mjs review "$HOME_DIR"
node packages/cli/dist/bin.mjs status --json "$HOME_DIR"
```

The feature map in `features/README.md` lists each user-facing feature with its full journey. Drive the feature your change touches, through every entry point the map lists for it.

## Evidence

Write proof files to `$EVIDENCE` (`$RUN/evidence`). Cleanup keeps that folder. For each journey, capture:

- the action and the state after it: a `snapshot -c` before and after, saved with `> "$EVIDENCE/<feature>-<step>.txt"`
- a screenshot only for drawing changes the accessibility tree can't show (`agent-browser --session $S screenshot "$EVIDENCE/<feature>.png"`)
- the side effect on disk. Edits write `$HOME_DIR/proposals.json`. `commit` rewrites `$HOME_DIR/layout.json` and records a revision. Copy or `cat` the file into the evidence folder
- for CLI steps, the command, stdout, stderr and exit code

Proof standards:

- Drive the real user path: clicks, keys and the CLI as documented. Don't PUT to `/api/proposals/layout` or other HTTP endpoints yourself. That is what the page tests in `packages/cli/test/*-writes.test.ts` already cover.
- Confirm both sides of a change. A pending edit shows `data-pending="true"` on the page and an entry in `proposals.json`. A commit changes `layout.json`, and the open page updates without a reload.
- The fixtures are the only seed data. If a journey needs a state no fixture has, report the journey as failed with the reason. Don't simplify the journey to make it pass.

## Cleanup

```sh
agent-browser --session $S close
.agents/skills/verify-axonometric/verify.sh cleanup "$RUN"
```

Cleanup stops the `serve` it started by the pid in `$RUN/serve.pid`. It copies the final home folder to `$EVIDENCE/home-final`, moves `serve.log` into evidence, and deletes the working copy. It refuses any path outside `/tmp/verify-axonometric` (or `$VERIFY_AXONOMETRIC_ROOT`). That root is fixed because `nix develop` points `TMPDIR` at a per-shell folder that can disappear. Never stop a server with `pkill -f axonometric`, which also matches your own shell (see `CONTRIBUTING.md`). Evidence stays in `$RUN/evidence` until you delete it.

## Helpers

`verify.sh` in this folder has three subcommands. Each is shown above:

- `verify.sh launch [fixture]` copies `packages/cli/test/fixtures/<fixture>` into a new run folder, starts `serve --port 0`, and prints the run variables.
- `verify.sh doctor <run-dir>` is the read-only health check.
- `verify.sh cleanup <run-dir>` stops our server and keeps the evidence.
