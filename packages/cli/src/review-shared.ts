import { placeStructures } from "@axonometric/contracts";
import type { MapData } from "@axonometric/contracts";
import { Array as Arr, Effect, Schema } from "effect";
import { CliError } from "effect/cli";

import type { HomePaths } from "./home-paths.ts";
import { loadMap } from "./map-files.ts";

export class ReviewRefused extends Schema.TaggedError<
  ReviewRefused,
  { readonly brand: unique symbol }
>()("ReviewRefused", { command: Schema.String, reason: Schema.String }) {
  public override get [CliError.userMessage]() {
    return `${this.reason} ${this.command} wrote nothing.`;
  }
}

export const structureNames = (data: MapData): ReadonlyMap<string, string> =>
  new Map(Arr.map(data.structures, ({ id, name }) => [id, name]));

export const loadReviewMap = Effect.fnUntraced(function* (
  paths: HomePaths,
  command: string
) {
  return yield* loadMap({
    arrange: (data, saved) => placeStructures(data, saved).layout,
    command,
    paths,
    strictProposals: true,
  });
});
