# Building a map

Work through these steps in order. Each ends with the condition that says it is done.

## 1. Read the inputs

Read the code and docs the map is about, the repo's `GLOSSARY.md` and ADRs if it has them, and any design document the engineer names. Ask which prior art you may use. They may forbid a branch or a source.

Boxes drawn before this step don't map to anything real. Done when you can name the real file, service or person behind each structure you plan, and say what you haven't read.

## 2. Discuss before drawing

Propose the structures and groups in chat, mapped to the system's real parts. Ask only what the repo can't tell you, as plain chat text. Take defaults for the rest and say which you took. If the system is small and the repo answers everything, state the plan and go on.

Done when the engineer has seen the structures and groups, and the defaults you took.

## 3. Pick the home folder

The home folder is `.scratch/<system>/map/`, or `docs/<system>/map/` in repos that commit design docs. `build` writes `SYSTEM.md` and `<system>.html` into the home folder's parent, so `.scratch/<system>/` or `docs/<system>/` holds the finished map.

If the repo's docs policy is unclear, ask the engineer which one applies before you create or commit anything. A `docs/` folder full of design docs points to `docs/`. A `.scratch/` line in `.gitignore` points to scratch. For example, a repo that commits only ADRs and a glossary wants `.scratch/`, so the map stays out of git.

`.scratch/` has to be ignored by git. `init` warns when it isn't. Tell the engineer, or add `.scratch/` to the repo's `.gitignore` if they agree.

The home folder holds:

| File | Who edits it |
|---|---|
| `data.mjs` | Only you. The map's meaning. The page never writes it. See `data`. |
| `layout.json` | The `layout` command and the engineer's page. Never edit it by hand. |
| `proposals.json` | The page and `verdict`. Leave it alone. |
| `history/` | `commit`. One file per revision. Leave it alone. |
| `.axonometric/` | The server's URL, process ID and lock. Leave it alone. |

## 4. Write the first map: the whole system

```sh
axonometric init <home>
```

This writes a starter `data.mjs`. Replace its contents with the real system, following `data`, `chapters` and `design`. Write the whole system in the first pass, not a slice of it. Don't write positions. `build` places every structure that has none. Write `data.mjs` with your file-editing tool, not a shell heredoc, which is brittle for long text.

```sh
axonometric build <home>
```

`build` checks the map for errors, saves the positions it chose to `layout.json`, and writes `SYSTEM.md` and the page. Errors block it, and each one names the field and the fix. Fix every error in one pass, then build again.

Done when `build` succeeds.

## 5. Make it legible

No text overlaps. `check` is where these are reported. `build` doesn't draw every chapter to look for them, so it prints none of them. Each warning names the structures or hop involved:

- overlapping boxes
- name tags on boxes
- routes under boxes
- overlapping zones
- labels, arrowheads and chips drawn over other things
- a hop's label with no clear spot beside its route in Plan view, which the drawing then leaves out. Shorten the label, or move the structures it passes apart so the route has room. A chapter that plays hops labels only those, so a hop it fades doesn't warn there
- routes that take a long way round
- route overrides that don't start and end on a footprint's edge

```sh
axonometric check <home>
```

Fix each warning with `layout`, then run `check` again.

```sh
axonometric layout <home> <structure> --x 14 --y 12
axonometric layout <home> <structure> --w 3 --d 2
```

Values land on half units. A field you leave out keeps its value. `layout` takes the map's lock, so it is safe while a server runs.

To reroute a hop the router gets wrong, give `layout` the hop's id and its route:

```sh
axonometric layout <home> --hop h-save --route "6,1 7,1 7,-1 9,-1 9,0"
axonometric layout <home> --hop h-save --route auto
```

List grid points from the edge of one footprint to the edge of the other, separated by spaces, with each point sharing `x` or `y` with the one before. `layout` refuses a route that doesn't start and end on the footprints' edges, has a diagonal leg or names a hop `data.mjs` lacks, and writes nothing. `--route auto` clears the override so the hop routes itself. It takes the map's lock and checks the file revision, like a move.

Before you change the layout, find out whether an engineer is watching:

```sh
axonometric status <home> --json
```

While `engineerPages` is above 0, the engineer has a page open, so propose with `layout --propose --reason` and let the engineer decide. With 0 engineer pages, or when no server runs, apply the change directly.

To learn what the engineer decided, pass `--since <time>` with `--json`. The first reply's `now` is the time to pass next. `decisions` then lists the engineer's accepts and discards of your changes after that time, oldest first, each with its `at`, your `change` and the `decision`. A change the engineer takes over by editing the same structure counts as discarded. A discard carries no reason. The server keeps the last 50 in memory, so a restart empties them. When the engineer decided more than 50 since your `--since`, the oldest are gone, and the reply says `"truncated": true`. You missed some decisions, so don't assume a change you can't find in `decisions` is still pending or was accepted: reread `proposals.json` for what is pending and `layout.json` for what landed. `truncated` is `false` when `decisions` holds everything after `--since`. Each reply gives a new `now`, so nothing is missed or listed twice.

To leave a move, resize or reroute for the engineer instead of applying it, add `--propose` and say why with `--reason`:

```sh
axonometric layout <home> server --x 14 --y 12 --propose --reason "Give the server room beside the page"
axonometric layout <home> --hop h-save --route auto --propose --reason "Let the router take the save hop"
```

The change waits in `proposals.json` as yours, and `layout.json` stays as it is. The engineer sees it in the page's Pending tab, grouped with your other changes that give the same reason, and accepts or discards it. A second proposal for the same structure or hop replaces your first. `layout` refuses a structure or hop the engineer has a pending change to, names their change, and writes nothing. After it writes, `layout` prints the drawing warnings of the map with every pending layout change applied.

Never edit `layout.json` by hand. A hand edit skips the lock and the revision check, so it can overwrite what the engineer just did in the page. Run `check` afterwards: it reports a route that doesn't start and end on a footprint's edge, or runs under a box.

Done when `check` prints 0 warnings, or you can say why each remaining warning is acceptable.

## 6. Look at it

Open the map and look at every chapter in both views. See `visual-check`. Done when each chapter reads cleanly in Iso and Plan view.

## 7. Report

Run `check` again immediately before you report, and report only a map with 0 errors.

```sh
axonometric check <home>
```

Tell the engineer where the files are and how to open the map (`axonometric serve <home>`, or the `<system>.html` file). Say what each chapter teaches, in a line. List the defaults you took. Then ask the few questions only the engineer can answer, not a generic list. Each one becomes a question in `data.mjs` with an ID (see `data`). Don't open issues unless asked.

## 8. Keep it current

`data.mjs` is the only place the map's meaning lives. `SYSTEM.md` and `<system>.html` are generated, and `build` overwrites them. After every change, edit `data.mjs`, then run `build` and `check`.

When the engineer answers a question or rejects an idea, record it, then sweep the whole map for the old wording: decisions, one-liners, chapter stories, deep dives, and the rebuilt `SYSTEM.md`. Grep the outputs for the old names. A banner on top of a stale section isn't enough, because the engineer reads everything. If the engineer says they don't get something, explain it with a concrete example before you resolve it.

## Let the engineer edit

```sh
axonometric serve <home>
```

`serve` runs in the foreground until Ctrl-C, so start it in the background. It prints the page's URL, and `axonometric status <home>` prints it again with the process ID. Pass `--port` to insist on one port (it fails if the port is busy), `--open` to open the engineer's browser, and `--allow-host <name>` behind a reverse proxy.

After an upgrade, a `serve` that an older release started may still be running. `status` and `serve` refuse it and print its process ID. Ask the engineer before stopping it, then run `serve` again. Open pages reload into the new release by themselves once it serves.

The served page opens for reading, with every editing control hidden. Tell the engineer to press Edit in the header, or the `e` key, to move structures or propose changes. The browser remembers the choice. Answering a question works without Edit. The built `<system>.html` file has no Edit and no editing at all.

The server rebuilds and updates open pages whenever `data.mjs` or `layout.json` changes. If `data.mjs` fails validation, the page keeps the last good map and shows the error. Run `check` to see it. The engineer's proposals reach you through `review`.
