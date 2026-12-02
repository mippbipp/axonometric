import { assert, describe, it } from "@effect/vitest";
import { Array as Arr, Record as Rec, Result, String as Str } from "effect";

import {
  proposalWorlds,
  proposeFlow,
  proposeGroupWithMembers,
  proposeHop,
  proposeStructure,
} from "../src/index.ts";
import type {
  FlowChange,
  HopChange,
  LayoutChange,
  MapData,
  MapState,
  Proposals,
  StructureChange,
} from "../src/index.ts";

const structure = (
  id: string,
  group = "g1"
): MapData["structures"][number] => ({
  code: Str.toUpperCase(id),
  group,
  howItsBuilt: "Built.",
  id,
  name: `Structure ${id}`,
  oneLiner: "One.",
  shape: "box",
  status: "live",
  whatItDoes: "Does.",
});

const data: MapData = {
  chapters: [],
  flows: [{ hops: ["h-ab"], id: "f1", name: "Main flow" }],
  format: 1,
  groups: [{ id: "g1", title: "One" }],
  hops: [{ from: "a", id: "h-ab", label: "a to b", to: "b" }],
  overview: { summary: "S", title: "T" },
  revision: 0,
  structures: [structure("a"), structure("b")],
};

const state: MapState = {
  data,
  layout: {
    format: 1,
    revision: 1,
    structures: {
      a: { d: 2, w: 2, x: 0, y: 0 },
      b: { d: 2, w: 2, x: 4, y: 0 },
    },
  },
  system: "t",
};

const empty: Proposals = { format: 1, layout: [], revision: 0 };

const withProposed = (): Proposals => {
  const grouped = Result.getOrThrow(
    proposeGroupWithMembers({
      change: { action: "add", group: { id: "g2", title: "Two" } },
      id: "c-group",
      members: [],
      proposals: empty,
      structures: proposalWorlds({ proposals: empty, state }).structure,
      world: proposalWorlds({ proposals: empty, state }).group,
    })
  );

  const cache: StructureChange = {
    action: "add",
    at: { d: 2, w: 2, x: 12, y: 0 },
    structure: {
      group: "g1",
      id: "cache",
      name: "Cache",
      shape: "store",
      status: "planned",
    },
  };

  return Result.getOrThrow(
    proposeStructure({
      change: cache,
      id: "c-cache",
      proposals: grouped,
      world: proposalWorlds({ proposals: grouped, state }).structure,
    })
  );
};

const moveB: LayoutChange = {
  by: "engineer",
  id: "c-move",
  kind: "move",
  moves: [{ position: { x: 4, y: 8 }, target: { id: "b", kind: "structure" } }],
};

const answer = (outcome: Result.Result<Proposals, string>) =>
  Result.isSuccess(outcome) ? "accepted" : outcome.failure;

const structureChanges: ReadonlyArray<readonly [string, StructureChange]> = [
  [
    "an add into a proposed group",
    {
      action: "add",
      at: { d: 2, w: 2, x: 20, y: 0 },
      structure: {
        group: "g2",
        id: "fresh",
        name: "Fresh",
        shape: "box",
        status: "planned",
      },
    },
  ],
  [
    "an id a proposed structure holds",
    {
      action: "add",
      at: { d: 2, w: 2, x: 20, y: 4 },
      structure: {
        group: "g1",
        id: "cache",
        name: "Other",
        shape: "box",
        status: "planned",
      },
    },
  ],
  [
    "a spot a pending move frees",
    {
      action: "add",
      at: { d: 2, w: 2, x: 4, y: 0 },
      structure: {
        group: "g1",
        id: "in-gap",
        name: "In gap",
        shape: "box",
        status: "planned",
      },
    },
  ],
];

const hopChanges: ReadonlyArray<readonly [string, HopChange]> = [
  [
    "a hop to a proposed structure",
    {
      action: "add",
      hop: { from: "a", id: "h-ac", label: "a to cache", to: "cache" },
    },
  ],
  [
    "a hop to a structure no proposal adds",
    { action: "add", hop: { from: "a", id: "h-ax", label: "a to x", to: "x" } },
  ],
];

const flowChanges: ReadonlyArray<readonly [string, FlowChange]> = [
  ["a rename", { action: "rename", flow: "f1", name: "Renamed" }],
  [
    "a flow with no hops in the map",
    { action: "hops", flow: "f1", hops: ["h-gone"] },
  ],
];

describe("the proposed map a proposal is checked against, with a group and a structure proposed", () => {
  const proposals = withProposed();

  it.each([
    { file: [], label: "with no pending edits", pending: undefined },
    { file: [moveB], label: "with a pending move", pending: [moveB] },
  ])(
    "gives the page and the server the same answers, $label",
    ({ file, pending }) => {
      const pageWorlds = proposalWorlds({ pending, proposals, state });

      const serverWorlds = proposalWorlds({
        proposals: { ...proposals, layout: file },
        state,
      });

      const answers = (worlds: typeof pageWorlds) => ({
        flows: Arr.map(flowChanges, ([, change]) =>
          answer(
            proposeFlow({
              change,
              id: "c-new",
              proposals,
              world: worlds.connection,
            })
          )
        ),
        hops: Arr.map(hopChanges, ([, change]) =>
          answer(
            proposeHop({
              change,
              id: "c-new",
              proposals,
              world: worlds.connection,
            })
          )
        ),
        structures: Arr.map(structureChanges, ([, change]) =>
          answer(
            proposeStructure({
              change,
              id: "c-new",
              proposals,
              world: worlds.structure,
            })
          )
        ),
      });

      assert.deepStrictEqual(answers(pageWorlds), answers(serverWorlds));
    }
  );

  const structureAnswers = (pending?: ReadonlyArray<LayoutChange>) => {
    const { structure: world } = proposalWorlds({ pending, proposals, state });

    return Rec.fromEntries(
      Arr.map(structureChanges, ([label, change]) => [
        label,
        answer(proposeStructure({ change, id: "c-new", proposals, world })),
      ])
    );
  };

  it("accepts an add into a proposed group, and refuses an id a proposed structure holds", () => {
    assert.deepInclude(structureAnswers(), {
      "an add into a proposed group": "accepted",
      "an id a proposed structure holds":
        'Another proposal already adds a structure with the id "cache".',
    });
  });

  it("frees a spot for an add once a pending move takes its structure away", () => {
    assert.include(
      structureAnswers()["a spot a pending move frees"],
      'would overlap "b"'
    );
    assert.strictEqual(
      structureAnswers([moveB])["a spot a pending move frees"],
      "accepted"
    );
  });
});
