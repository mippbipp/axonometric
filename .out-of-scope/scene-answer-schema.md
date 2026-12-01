# Decoding the scene answer from the check worker in full

The page checks the outer shape of a scene answer from the check worker, then casts the message to `SceneAnswer`. It doesn't decode the scenes and routes inside it.

## Why this is out of scope

`readSceneAnswer` decodes `kind`, `ask`, `done` and `fitted`, checks that `drawn` is an array and `routes` a record, and casts the rest. The proposed fix was to give `drawn` and `routes` real schemas so the decoded value can be returned without a cast.

The other worker answers, `DraftAnswer` and `CheckAnswer`, are decoded in full. They are small: a placement, a count, a list of problems. A scene answer carries every drawn scene for a map, each with all its structures, hops, zones and their screen points, plus a route for every hop. The worker moved that drawing off the page in #274 to bring the longest main-thread task after Propose on flake-pipeline from 1208 ms to 71 ms. Decoding every point of every scene on the page would put part of that work back on the main thread, for every answer.

The message can't come from anywhere else. The worker is inlined into the page's bundle, and it builds the answer from the same `DrawnScene` and `HopRoute` types the cast names. The page and the worker can't come from different builds.

Writing full schemas also means a `Schema` for `Scene`, `SceneStructure`, `SceneHop`, `SceneZone`, `TextGrowth` and `HopRoute` in contracts, kept in step with those interfaces by hand or by deriving the interfaces from the schemas. That is a wide change to contracts for a message that only one file reads.

## What would reopen this

- The scene answer crossing a boundary the page doesn't build, such as a worker loaded from another origin or a message from another window.
- `Scene` and `HopRoute` gaining schemas for another reason, so that decoding the answer costs no new code. Measure the decode on flake-pipeline before using it.

## Prior requests

- #291: "Fix the casts and swallowed errors the comment pass couldn't fix in place"
