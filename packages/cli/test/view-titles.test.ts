import { views } from "@axonometric/contracts";
import { viewDrawings } from "@axonometric/drawing";
import { NodeServices } from "@effect/platform-node";
import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Effect, FileSystem, Path, String as Str } from "effect";

describe("view titles", () => {
  it.effect(
    "are headings of the glossary, one per view",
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
        const titles = Arr.map(views, (view) => viewDrawings[view].title);

        assert.deepStrictEqual(
          Arr.filter(titles, (title) => !Arr.contains(headings, title)),
          []
        );
        assert.strictEqual(new Set(titles).size, titles.length);
      }).pipe(Effect.orDie, Effect.provide(NodeServices.layer)),
    10_000
  );
});
