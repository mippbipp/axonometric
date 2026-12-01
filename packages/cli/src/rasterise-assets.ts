import { createRequire } from "node:module";

import { Effect, FileSystem, Path } from "effect";

export const resvgWasm = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;

  const wasm = createRequire(import.meta.url).resolve(
    "@resvg/resvg-wasm/index_bg.wasm"
  );

  return yield* fs.readFile(wasm);
});

const fontFiles = [
  "LiberationMono-Regular.ttf",
  "LiberationMono-Bold.ttf",
] as const;

export const resvgFonts = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;

  return yield* Effect.forEach(
    fontFiles,
    (name) =>
      fs.readFile(
        path.join(import.meta.dirname, "..", "assets", "fonts", name)
      ),
    { concurrency: 1 }
  );
});
