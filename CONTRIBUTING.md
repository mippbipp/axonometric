# Contributing

## Development

Work in the Nix flake's dev shell, with `nix develop -c <command>` or direnv's `.envrc`. It provides Bun, Node 24, agent-browser and the Chromium the page tests open. Bun installs dependencies and runs scripts, and Node runs the tests and the bundle, so npm users' runtime stays covered. Outside the shell, install Bun 1.4.4 and Node 24.22.2 (`.node-version`), and run `bunx playwright install chromium` in `packages/cli` to fetch the browser. Install with `bun install`.

Stop `serve` with the process id that `axonometric status <home>` prints, for example `kill <pid>`. Never use `pkill -f axonometric`. It matches any command line that contains the text, including your own shell, and kills it.

`nix/package.nix` fetches the dependencies with `bun install --frozen-lockfile` in a fixed-output derivation, `bunDeps`, and pins one hash of the result. After any change to `bun.lock`, run `nix build`, then copy the `got: sha256-...` value from the hash mismatch error into `bunDeps`' `outputHash`. CI's Nix job fails until you do.

## Running tests

While you work, run only the test files you're changing, such as `bun run --cwd packages/cli vitest run test/check.test.ts` for the CLI or `bun run --cwd packages/contracts vitest run test/zones.test.ts` for contracts. The CLI tests run the built CLI bundle and the editor's built page, so run `bun run build` after changing source before running a CLI test file on its own. `bun run test` builds first by itself.

Before you finish, run the whole suite once with `bun run test`. CI also runs it on all three operating systems, on draft pull requests too.

CI runs on the pull request merged with main, not on your branch alone. Merge `origin/main` into your branch and resolve any conflicts before you open or update a pull request. If the merge touches nothing your change touches, don't rerun the full suite. CI tests the merge. If CI fails but your local tests pass, first check whether your branch is behind main.

CI runs the CLI tests as 2 shards on each OS, split by how long each file takes. `packages/cli/test/shard-sequencer.ts` holds the per-file times. After you add a slow CLI test file, add its time there so the shards stay even. `shard-sequencer.test.ts` fails when a shard holds over 60% of the time.

### Choosing local tests

Don't pick test files by name. Grep `packages/cli/test` for the things your change touches: the `data-*` hooks, selectors, request checks and message text. For example, after changing a message or a hook:

```sh
grep -rn "data-structure-panel" packages/cli/test | head
grep -rln "the exact message text" packages/cli/test
```

Past agents chose by file name and missed the export test that checks for no network requests and the rerouting test that compares the panel with `check`. Each showed up only in a full run. Run every file the grep finds.

If you change when a page region is ready, update every test that waits on that region in one pass. Find them by grepping for the region's hook or selector. A test left waiting on the old signal fails intermittently, and that failure comes from your change, not from a flaky test.

### Stress-testing a test

`.github/workflows/stress.yml` runs one CLI test file many times on one CI runner, several copies at once. Use it to reproduce a flaky test before you fix it, and to show that the fix holds. Several copies at once load the runner the way a full CI run does. Some flakes only fail that way: #275 failed 7 of 120 runs with 4 copies at once, and 0 of 60 runs one at a time.

Push your branch, then start the workflow on it:

```sh
gh workflow run stress.yml --ref <branch> \
  -f os=windows-latest -f file=test/editing.test.ts -f name="the pending look" \
  -f rounds=30 -f copies=4
gh run list --workflow stress.yml --branch <branch> --limit 1
```

`file` is relative to `packages/cli`, and `name` is a test-name pattern for `vitest -t`. Leave `name` out to run the whole file. The run's summary prints the number of failed runs out of `rounds` times `copies`. Put the run links from before and after the fix in the pull request.

## Benchmarks

`perf/` holds strobe benches, which compare a branch against `main` with strobe's verdicts. CI doesn't run them. The strobe skill in `.agents/skills/strobe/SKILL.md` says how to read the results.

`perf/drag.bench.ts` drags `updater` on the flake pipeline map's last chapter and times each pointer move until the page paints it, then waits until the drag warnings panel has checked every chapter. Its setup copies the fixture into a fresh temporary home folder, starts the variant's own `axonometric serve` from `packages/cli/dist` on a free port, and stops it by process id. A variant is a build of the whole repository, so strobe runs `bun run build` in it.

`bun run perf` runs `strobe bench perf/drag.bench.ts`. Pass strobe's flags after it:

```sh
bun run perf --head . --check --headless              # does the bench run? No verdict.
bun run perf --head . --aa --headless                 # same build both sides: checks the method, no change expected
bun run perf --base main --head . --headless          # is this branch faster or slower than main?
```

An A/A run compares a build with itself, so a trustworthy result reads `same`. On a noisy machine it can read `unclear` or `underpowered` instead, which means the machine is too noisy for a verdict. Run it again on a quieter machine.

On a machine with no display, add `--headless`. Close other work first. Strobe refuses a verdict on a busy machine.

## The agent guide

The text `axonometric docs` prints lives in `packages/cli/docs/*.md`, one file per topic, plus `overview.md`. `tsdown` embeds the files in the bundle, so edit the Markdown and run `bun run build`. A new topic needs its file and an entry in `topics` in `packages/cli/src/docs.ts`, which also adds it to the topic list that `axonometric docs` prints.

`test/docs.test.ts` runs every command in the docs' `sh` blocks against the fixtures, so a command in a guide has to work as written. Use `<home>`, `<structure>` and `<item>` as placeholders. Write a command in a block only if it can run there. Prose can show a command with other placeholders in backticks, as long as its subcommand exists.

The skill is `skills/axonometric/SKILL.md`. It stays a stub that sends the agent to `axonometric docs`, so put instructions in the docs, not in the skill. `npx skills add mippbipp/axonometric` finds it under `skills/` and installs that folder alone, so put nothing else in it.

## Pinning GitHub Actions

Every `uses:` in `.github/workflows/` names an exact version, such as `actions/checkout@v7.0.1`. `.github/workflows/actions.lock` locks each one to a commit, so a moved tag can't change what CI or a release runs. The `gh actions-lock` extension generates it.

```sh
gh extension install github/gh-actions-lock --pin v0.4.1
gh actions-lock
```

Run `gh actions-lock` after you add or change a `uses:` line, and commit the updated lockfile. The pre-commit hook runs `gh actions-lock --verify-local` when a workflow file is staged. The `lockfile` CI job runs `gh actions-lock --verify`.

## Releasing

To release, run the Release workflow from `main` in the Actions tab and pick the version bump. Its `bump` job commits the new version to `main`, tags it, and starts the workflow again on the tag. That run builds the standalone binaries, stages the npm package and publishes the binaries as a GitHub Release. The staged npm version goes live once the maintainer approves it with 2FA. A tag pushed by hand, such as `v0.1.0-rc.1` for a pre-release, releases the same way.

If the version push succeeds but the dispatch fails, run `gh workflow run release.yml --ref v<version>`. Running the workflow from `main` again refuses a commit that already has a release tag.
