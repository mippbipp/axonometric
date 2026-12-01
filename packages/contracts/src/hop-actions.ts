import { Array as Arr, Match, Option } from "effect";
import { dual } from "effect/Function";

import type { HopChange } from "./hop-change.ts";
import type { Hop, MapData } from "./map-data.ts";
import { quoteText } from "./review-quote.ts";
import type { Facts } from "./review-report.ts";

/** The ids of the flows that list hop `hop`, in the order the map lists them. */
export const flowsOfHop: {
  (hop: string): (data: Pick<MapData, "flows">) => ReadonlyArray<string>;
  (data: Pick<MapData, "flows">, hop: string): ReadonlyArray<string>;
} = dual(
  2,
  (data: Pick<MapData, "flows">, hop: string): ReadonlyArray<string> =>
    Arr.map(
      Arr.filter(data.flows, (flow) => flow.hops.includes(hop)),
      ({ id }) => id
    )
);

type Action = HopChange["action"];

type Of<A extends Action> = Extract<HopChange, { action: A }>;

export interface HopNames {
  readonly hop: (id: string) => string;
  readonly structure: (id: string) => string;
}

const hopFacts = (
  fields: Readonly<Record<string, string | boolean | ReadonlyArray<string>>>
): Facts => ({ hop: fields });

const whole = (hop: Hop, flows: ReadonlyArray<string>) =>
  hopFacts({
    flows,
    from: hop.from,
    id: hop.id,
    label: hop.label,
    to: hop.to,
  });

export interface HopAction<A extends Action> {
  readonly describe: (change: Of<A>, names: HopNames) => string;
  readonly facts: (
    change: Of<A>,
    current: Option.Option<Hop>,
    data: Pick<MapData, "flows"> | undefined
  ) => { readonly after: Facts; readonly before: Facts };
  readonly isCurrent: (change: Of<A>, data: Pick<MapData, "hops">) => boolean;
  readonly label: string;
  readonly marks: (change: Of<A>) => {
    readonly proposed: ReadonlyArray<string>;
    readonly removed: ReadonlyArray<string>;
  };
  readonly summary: (change: Of<A>, item: string, names: HopNames) => string;
  readonly targets: (change: Of<A>) => ReadonlyArray<{
    readonly id: string;
    readonly kind: "structure" | "hop";
  }>;
  readonly text: (change: Of<A>) => Option.Option<string>;
  readonly toData: (change: Of<A>, data: MapData) => MapData;
  readonly withText: (change: Of<A>, text: string) => HopChange;
}

export const hopActions = {
  add: {
    describe: ({ hop }, names) =>
      `Draw hop “${hop.label}” from ${names.structure(hop.from)} to ${names.structure(hop.to)}`,
    facts: ({ hop }) => ({
      after: hopFacts({
        from: hop.from,
        id: hop.id,
        label: hop.label,
        to: hop.to,
      }),
      before: null,
    }),
    isCurrent: () => false,
    label: "add hop",
    marks: ({ hop }) => ({ proposed: [hop.id], removed: [] }),
    summary: ({ hop }, item, names) =>
      `add hop ${item}: ${quoteText(hop.label)} from ${quoteText(names.structure(hop.from))} to ${quoteText(names.structure(hop.to))}, provisional id ${hop.id}`,
    targets: ({ hop }) => [
      { id: hop.from, kind: "structure" },
      { id: hop.to, kind: "structure" },
    ],
    text: ({ hop }) => Option.some(hop.label),
    toData: ({ hop }, data) =>
      Arr.some(data.hops, ({ id }) => id === hop.id)
        ? data
        : {
            ...data,
            hops: [
              ...data.hops,
              { from: hop.from, id: hop.id, label: hop.label, to: hop.to },
            ],
          },
    withText: (change, label) => ({
      ...change,
      hop: { ...change.hop, label },
    }),
  },
  delete: {
    describe: ({ hop }, names) => `Delete hop “${names.hop(hop)}”`,
    facts: (_change, current, data) => ({
      after: hopFacts({ deleted: true }),
      before: Option.match(current, {
        onNone: () => null,
        onSome: (found) =>
          whole(found, data === undefined ? [] : flowsOfHop(data, found.id)),
      }),
    }),
    isCurrent: () => false,
    label: "delete hop",
    marks: ({ hop }) => ({ proposed: [], removed: [hop] }),
    summary: ({ hop }, item, names) =>
      `delete hop ${item}: ${quoteText(names.hop(hop))}`,
    targets: ({ hop }) => [{ id: hop, kind: "hop" }],
    text: () => Option.none(),
    toData: (_change, data) => data,
    withText: (change) => change,
  },
  relabel: {
    describe: ({ hop, label }, names) =>
      `Relabel hop “${names.hop(hop)}” to “${label}”`,
    facts: ({ label }, current) => ({
      after: hopFacts({ label }),
      before: Option.match(current, {
        onNone: () => null,
        onSome: (found) => hopFacts({ label: found.label }),
      }),
    }),
    isCurrent: ({ hop, label }, data) =>
      Arr.some(data.hops, (found) => found.id === hop && found.label === label),
    label: "relabel hop",
    marks: ({ hop }) => ({ proposed: [hop], removed: [] }),
    summary: ({ hop, label }, item, names) =>
      `relabel hop ${item}: ${quoteText(names.hop(hop))} to ${quoteText(label)}`,
    targets: ({ hop }) => [{ id: hop, kind: "hop" }],
    text: ({ label }) => Option.some(label),
    toData: ({ hop, label }, data) => ({
      ...data,
      hops: Arr.map(data.hops, (found) =>
        found.id === hop ? { ...found, label } : found
      ),
    }),
    withText: (change, label) => ({ ...change, label }),
  },
} satisfies { readonly [A in Action]: HopAction<A> };

const bindHop = <A extends Action>(entry: HopAction<A>, given: Of<A>) => ({
  describe: (names: HopNames) => entry.describe(given, names),
  facts: (
    current: Option.Option<Hop>,
    data: Pick<MapData, "flows"> | undefined
  ) => entry.facts(given, current, data),
  isCurrent: (data: Pick<MapData, "hops">) => entry.isCurrent(given, data),
  label: entry.label,
  marks: () => entry.marks(given),
  summary: (item: string, names: HopNames) => entry.summary(given, item, names),
  targets: () => entry.targets(given),
  text: () => entry.text(given),
  toData: (data: MapData) => entry.toData(given, data),
  withText: (text: string) => entry.withText(given, text),
});

/**
 * The entry for `change`'s action, bound to `change`. The table types each
 * entry by its own action's change; this is the one place that matches the
 * two up, so no other code names an action.
 */
export const hopActionOf = (change: HopChange) =>
  Match.value(change).pipe(
    Match.discriminatorsExhaustive("action")({
      add: (found) => bindHop(hopActions.add, found),
      delete: (found) => bindHop(hopActions.delete, found),
      relabel: (found) => bindHop(hopActions.relabel, found),
    })
  );
