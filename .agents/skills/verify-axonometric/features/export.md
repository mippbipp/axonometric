# Export

The engineer exports the map from the page's Export menu as an SVG or PNG of the current view and chapter, or as an Excalidraw file of the whole map. `axonometric export` writes the same files from a terminal.

## Sub-features

- `export-menu` opens a menu with `SVG of this view and chapter`, `PNG of this view and chapter`, `Excalidraw file of the whole map`, and a `White background` checkbox.
- `export-download` downloads the chosen file from the page.
- `export-cli` writes a file with `--format`, `--view`, `--chapter`, `--flow`, `--background`, `--proposed` and `-o`.

## How to get to it (user POV)

- Choose `Export` in the page header.
- Run `node packages/cli/dist/bin.mjs export "$HOME_DIR" [flags]`.

## Driving it with agent-browser

Preconditions:

- A fresh launch of `flake-pipeline` that passes doctor, with the page open.

- **Open the menu.** Run `find role button click --name "Export"`. The snapshot shows `button "Export" [expanded=true]` and the four menu items. Press `Escape` to close it.
- **Download from the page.** Open the menu, then run `find role menuitem click --name "SVG of this view and chapter"`. agent-browser reports the download, and the file starts with `<?xml` and contains `<svg`.
- **CLI export.** Run `node packages/cli/dist/bin.mjs export "$HOME_DIR" --format svg --view plan -o "$EVIDENCE/plan.svg"`. Exit code 0, stdout `Wrote <path>.`, and the file starts with `<?xml` followed by an `<svg` element with a `viewBox`.
- **Proposed layout.** With a pending resize, export with `--proposed` and without it. The two SVGs differ.

## Gotchas

- `home` is a positional argument. Without it, `export` prints its help and exits with code 1.
- Without `-o`, the file goes next to `SYSTEM.md` in the map's output folder, which is inside the run's home and is copied to `$EVIDENCE/home-final` at cleanup.
- `export` validates the map first and writes nothing if the map has an error.
- How agent-browser saves a download is not yet verified here. If it fails, report the page download as unverified, not as verified through the CLI export.
