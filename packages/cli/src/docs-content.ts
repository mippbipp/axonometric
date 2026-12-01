import {
  Effect,
  FileSystem,
  Path,
  Record as Rec,
  String as Str,
  Array as Arr,
} from "effect";

import { DocsNotFound } from "./docs-error.ts";

export const docsContent: Effect.Effect<
  Readonly<Record<string, string>>,
  DocsNotFound,
  FileSystem.FileSystem | Path.Path
> = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folder = path.join(import.meta.dirname, "..", "docs");

  const names = yield* fs
    .readDirectory(folder)
    .pipe(Effect.mapError(() => DocsNotFound.make({ file: folder })));

  const files = Arr.filter(names, Str.endsWith(".md"));

  const texts = yield* Effect.forEach(
    files,
    (file) =>
      fs.readFileString(path.join(folder, file)).pipe(
        Effect.mapBoth({
          onFailure: () => DocsNotFound.make({ file: folder }),
          onSuccess: (text) => [Str.slice(0, -3)(file), text] as const,
        })
      ),
    { concurrency: 1 }
  );

  return Rec.fromEntries(texts);
});
