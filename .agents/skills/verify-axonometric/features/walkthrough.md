# Walk through chapters

The engineer opens the map and steps through its chapters. Each chapter reveals structures and plays its hops. The Details tab tells the chapter's story, and the engineer can switch between the Iso and Plan views and zoom.

## Sub-features

- `chapter-next-prev` moves one chapter with `]` and `[`, or with `Next ▸` and `◂ Back`.
- `chapter-rail` jumps to a chapter from the `Chapters` navigation.
- `view-toggle` switches Iso and Plan with `v` or the `Iso` and `Plan` radios.
- `zoom` zooms in, out and to fit.
- `side-index` lists structures by group and says when hidden ones appear.

## How to get to it (user POV)

- Open the served URL. The page starts on chapter 1 in the Iso view.
- Press `]`, `[` or `v` with focus on the page.
- Choose `Next ▸`, `◂ Back`, a `Chapter N: ...` button, or a view radio.

## Driving it with agent-browser

Preconditions:

- A fresh launch of `flake-pipeline` that passes doctor.

- **Open.** Run `agent-browser --session $S open "$URL"`. The title is `Flake update pipeline · axonometric`, and the Details tab shows the heading `Monday, 02:00`.
- **Next by key.** Run `agent-browser --session $S press "]"`. `eval 'document.querySelector("[data-walkthrough]").dataset.chapter'` returns `"c-pr"`, and the Details heading reads `One branch, one PR`.
- **Back by button.** Run `find role button click --name "◂ Back"`. The chapter returns to chapter 1, and `◂ Back` is disabled.
- **Rail jump.** Run `find role button click --name "Chapter 8: The whole pipeline"`. The chapter is `"c-all"`, and the side index no longer says "revealed in chapter N" for any structure.
- **View toggle.** Run `press v`. `snapshot -i -c` shows radio `Plan` with `checked=true`. Press `v` again to return to Iso.
- **Zoom.** Run `find role button click --name "Zoom to fit"`, then `"Zoom in"`. Capture a screenshot only if the change under test is in the drawing.

## Gotchas

- The keys do nothing while focus is in a text field, such as an answer box.
- `data-chapter` holds the chapter id from `data.mjs`, not its number.
- Packets play on a loop. The `‖ Pause` button stops them when a screenshot needs to be stable.
