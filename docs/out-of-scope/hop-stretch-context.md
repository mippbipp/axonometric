# A separate context for the hop line being drawn

`HopDrafting`, the value `useHopDraft` returns, includes `stretchTo`, which sets the hop line being drawn from an edge handle. Only `EdgeHandles` should call it. The proposal was to move `stretchTo` into its own context that only `EdgeHandles` reads, so no other component could set the line.

## Why this is out of scope

`stretchTo` has one caller, `EdgeHandles`, and the other readers of `useHopDraft` only read `stretch` or the draft: the spotlight, the hop line and the draw-hop form. A second caller would show up in review as a component drawing a line it doesn't own.

Splitting the context would add a provider value, a hook and a context to guard against a mistake nobody has made. `HopDraftProvider` would also hand out two values that change together, which makes the pair harder to follow than one value is.

## What would reopen this

- A second component that needs to set the stretch line, or a bug where one did.

## Prior requests

- #292: "Add checks for rules that only a deleted comment stated"
