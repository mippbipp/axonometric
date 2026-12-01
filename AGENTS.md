# Agents

## Package manager

This repo uses bun (`packageManager` in `package.json`). When a skill or doc
says `npm`, `npx`, `pnpm` or `yarn`, use `bun` or `bunx` instead.

Lint, format and typecheck with `bun run ox`; fix with `bun run ox:fix`.

## Coding standards

Before you write or review code, read `CODING_STANDARDS.md`.

## Testing

- After a change, run `bun run test:affected` to run only the tests the
  change affects. Use `bun run test:failed` to rerun the last failures.
- `test:affected` skips the CLI package. Almost every CLI test loads the whole
  CLI, so pick CLI test files as `CONTRIBUTING.md` says under "Choosing local
  tests".
- Before you finish, run `bun run test` once for the whole suite.

## Building UI

Use `agent-browser` for browser automation. Before the first use, run
`agent-browser skills get core` and follow it.

Prove a change a user can see with the `verify-axonometric` skill. It
launches the stack against a local Convex backend and drives it with
`agent-browser`.

When frontend skills disagree, the one higher in this list wins:

1. `ui-sdk` and `shadcn` decide how components behave and look (see "Using
   ui-sdk" in `CODING_STANDARDS.md`).
2. `vercel-composition-patterns` for component APIs: compound components, and
   `children` or explicit variants in place of boolean props.
3. `react-doctor` checks the code. Run `bunx react-doctor --verbose --scope changed`
   after React changes and `bunx react-doctor design --verbose` before a PR. The
   pre-commit hook blocks on react-doctor warnings.
4. `agent-browser skills get modern-web-guidance` verifies motion, overlays,
   images and theming in a real browser. Where ui-sdk ships the component, keep
   ui-sdk's implementation and take only the guide's browser checks.

## Using Effect

This repo uses Effect 4. Before writing any Effect code, read
`node_modules/effect/AGENTS.md` **completely**, and follow the
links in the file when required. For APIs the guide doesn't
cover, search the source in `node_modules/effect/src`.

## Using Turborepo

Before changing `turbo.jsonc` or turbo commands, read `docs/README.md` in the
installed `turbo` package (find it with
`bun -p "require.resolve('turbo/package.json')"`), then the pages it points to.

## Agent skills

### Issue tracker

Issues live in GitHub Issues (`mippbipp/axonometric`, via `gh`). See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-label vocabulary, each label string equal to its role name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: root `GLOSSARY.md` + `docs/adr/`. See `docs/agents/domain.md`.

### Review bots

Before you open a pull request or answer a Greptile comment, read `docs/agents/review-bots.md`. A pull request needs 5/5 on its head commit before it merges. The maintainer decides when to merge, and can waive the score.

### Development

Read `CONTRIBUTING.md` before running commands or changing `bun.lock`.
