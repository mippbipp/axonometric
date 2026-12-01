import { NodeServices } from "@effect/platform-node";
import { Effect, FileSystem, Path } from "effect";

import type { HomeFiles } from "./harness.ts";

const readFixtures = (names: ReadonlyArray<string>): Effect.Effect<HomeFiles> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const folder = path.join(import.meta.dirname, "fixtures");
    const files: Record<string, string> = {};

    for (const name of names) {
      files[name] = yield* fs.readFileString(path.join(folder, name));
    }

    return files;
  }).pipe(Effect.orDie, Effect.provide(NodeServices.layer));

export const minimalMap: Effect.Effect<HomeFiles> = readFixtures([
  "pipeline/map/data.mjs",
  "pipeline/map/layout.json",
]);

export const shapesMap: Effect.Effect<HomeFiles> = readFixtures([
  "shapes/map/data.mjs",
  "shapes/map/layout.json",
]);

export const fullMap: Effect.Effect<HomeFiles> = readFixtures([
  "review/map/data.mjs",
  "review/map/layout.json",
  "review/adr/0001-local-server.md",
  "review/research/clipboard.md",
]);

export const crowdedMap: Effect.Effect<HomeFiles> = readFixtures([
  "crowded/map/data.mjs",
  "crowded/map/layout.json",
]);

export const pipelineMap: Effect.Effect<HomeFiles> = readFixtures([
  "flake-pipeline/map/data.mjs",
  "flake-pipeline/map/layout.json",
  "flake-pipeline/adr/0009-flake-update-pipeline.md",
  "flake-pipeline/adr/0018-per-arch-build-gate.md",
]);

export const updatePipelineMap: Effect.Effect<HomeFiles> = readFixtures([
  "update-pipeline/map/data.mjs",
]);
