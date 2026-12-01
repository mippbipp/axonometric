import { Array as Arr, Effect } from "effect";

import { defaultSpotFor, proposalProblems } from "../src/index.ts";
import type { Layout, MapData, Shape } from "../src/index.ts";
import { fixture, placedFixture } from "./fixture-maps.ts";

export const spotFixtures = [
  "pipeline",
  "shapes",
  "review",
  "crowded",
  "plan-labels",
  "flake-pipeline",
  "update-pipeline",
] as const;

const spotMap = (
  name: string
): Effect.Effect<{ readonly data: MapData; readonly layout: Layout }> =>
  name === "update-pipeline" ? placedFixture(name) : fixture(name);

export interface SpotCase {
  readonly group: string;
  readonly name: string;
  readonly shape: Shape;
}

export const spotCasesOf = (name: string) =>
  Effect.map(spotMap(name), (map) => ({
    cases: Arr.flatMap(
      Arr.isReadonlyArrayNonEmpty(map.data.chapters)
        ? map.data.groups
        : map.data.groups.slice(0, 1),
      ({ id: group }) =>
        Arr.map(["New structure", "Build cache"], (structure): SpotCase => ({
          group,
          name: structure,
          shape: "box",
        }))
    ),
    map,
  }));

export const spotAnswer = (
  { data, layout }: { readonly data: MapData; readonly layout: Layout },
  asked: SpotCase
) => {
  const { added, spot } = defaultSpotFor({ data, layout, ...asked });

  const problems = proposalProblems({
    before: { data, layout },
    items: [
      {
        change: {
          action: "add",
          at: spot,
          structure: { ...asked, id: "draft-structure", status: "planned" },
        },
        id: "preview",
        kind: "structure",
      },
    ],
  });

  return {
    ...asked,
    added,
    spot,
    warnings: Arr.map(problems, ({ added: isNew, problem }) => ({
      added: isNew,
      message: problem.message,
    })),
  };
};
