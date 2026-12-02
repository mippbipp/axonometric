import { views } from "@axonometric/contracts";
import { viewDrawings } from "@axonometric/drawing";
import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect, FileSystem, Path, String as Str } from "effect";

describe("view titles", () => {
  it.effect(
    "are each view's heading in the glossary",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;

        const glossary = yield* fs.readFileString(
          path.join(import.meta.dirname, "..", "..", "..", "GLOSSARY.md")
        );

        const headings = Arr.flatMap(Str.split("\n")(glossary), (line) => {
          const heading = /^\*\*(?<term>.+)\*\*:$/u.exec(line)?.groups?.term;

          return heading === undefined ? [] : [heading];
        });
        for (const view of views) {
          const heading = `${Str.capitalize(view)} view`;

          assert.include(headings, heading);
          assert.strictEqual(viewDrawings[view].title, heading);
        }
      }).pipe(Effect.orDie, Effect.provide(NodeServices.layer)),
    10_000
  );
});
