# Coding standards

These rules cover what `bun run ox` can't check. Each names the pull request where breaking it caused a bug.

## Cache and comparison keys

A key for a cache, or for telling whether two requests ask for the same work, holds every input the work reads. Two different inputs never share a key.

- Build the key in one function beside the cache, as `sceneKeyOf` in `packages/contracts/src/scene-cache.ts` does. A new input then has one place to go.
- Encode the parts as a JSON array, and encode a set as its sorted ids, as `setKeyOf` does. A map id can hold any text, so ids joined with a separator collide: `["a,b"]` and `["a", "b"]` both made `a,b` in #272.
- Give each kind of item its own prefix when kinds share one set of keys. `structureKey` in `packages/editor/src/structure-key.ts` prefixes structure ids, because a structure can be named `group:loop` (#235).
- Test the key with two inputs that differ in one part, and check that each gets its own answer, as `packages/contracts/test/chapter-checks.test.ts` does. #274's worker request key left out the view and the fit's extra points, and no test failed.

## Server fields across releases

`status` and `serve` refuse a server that another release started, and an open page reloads when its server is another release (#280). The CLI and the page only talk to a server of their own release.

- Make a new field in `ServerStatus`, `ServerEvent`, `ServedPage` or `ServerState` required, with no fallback for a server that lacks it.
- Keep a field optional only when an older release's copy has to decode so that it can be refused, as `RecordedServer.version` is.
- Files in a map's home folder, such as `layout.json` and `proposals.json`, outlive a release. A change to their shape still has to read what an older release wrote.

## Work that grows with the map

The map decides how many spots `packages/contracts/src/placement.ts` tries.

- Call `onWork("slot")` for each spot a loop tests and `onWork("drawing")` for each drawing, so that `placeStructuresWith` counts all the work.
- Cap every search whose size depends on the map, such as the spots along a zone's side. A zone 10,000 units wide made #273 score over 160,000 spots.
- Add a case to `packages/contracts/test/placement.test.ts` that holds the count to a ceiling, with the measured count in a comment. Set the ceiling low enough that the search without its cap fails it.

## Page tests

The tests in `packages/cli/test` that open the page run on busy CI runners on three operating systems. A test that relies on timing passes locally and fails there.

- Wait for the state you assert: a selector with `waitFor`, or a write count with `waitForRevision` (#249, #261, #262).
- Wait for every write a gesture makes. A drop into another group's zone writes the move and then the group change, so the test waits for revision 2 (#243, #275).
- Order steps by a signal, such as a selector, a revision, a `load` event or a child process's first line of output. A fixed `Effect.sleep` passes on a fast machine and fails on a busy one.
- Hold a time limit to CPU time, as `mainThreadCpu` in `add-structure-big-map.test.ts` does. A busy runner stretches wall time, and in #277 a task with about 30 ms of work took 215 ms.
- To test what a page does when its server changes, stop `serve` and start a stand-in server on the same port in a child process, as `streamAs` in `live-reload.test.ts` does. The browser reopens a dropped events stream by itself, so a route that replaces only the first response misses the reconnect.
- Before you call a flaky test fixed, run it with the stress workflow, as "Stress-testing a test" in `CONTRIBUTING.md` describes.

## Styling ui-sdk state

Style a selected ui-sdk part with `data-[selected]:`, as the Tabs wrapper in `packages/ui/src/components/tabs.tsx` does (#129). ui-sdk marks a selected part with an empty `data-selected` attribute. The `data-selected:` variant that `packages/ui/src/styles/shadcn-tailwind.css` defines matches only `data-selected="true"`, so it never styles a ui-sdk part. Before you use another variant from that file on a ui-sdk part, read its selector there, and check the styled state in a real browser.

## Keyboard menus

Open a menu from the keyboard with `useContextMenu` in `packages/editor/src/open-context-menu.ts`. It reads Shift+F10 and the context-menu key from `keydown`, because macOS Chromium sends Shift+F10 with no `contextmenu` event. A test of a keyboard menu drops the page's `contextmenu` events first, so every OS takes the macOS path. The context menu test in `structure-page.test.ts` shows how.
