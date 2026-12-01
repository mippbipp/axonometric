// oxlint-disable effecttsgo/missing-pipeable-signature -- these are called with their arguments in hand from components, never piped.

import type { ItemStatus, TextField } from "@axonometric/contracts";
import { Array as Arr, Option } from "effect";

import { entriesOfKind, useReview } from "./review-context.ts";
import type { KindEntry } from "./review-context.ts";

export type Entry = KindEntry<"suggestion">;

export const wasTaken = (status: ItemStatus) =>
  status.state === "reviewed" && status.verdict.verdict !== "rejected";

export const useSuggestionFor = (
  structure: string,
  field: TextField
): Option.Option<Entry> => {
  const entries = useReview()?.entries ?? [];

  const mine = Arr.filter(
    entriesOfKind(entries, "suggestion"),
    ({ item }) => item.target.id === structure && item.field === field
  );

  return Option.orElse(
    Arr.findFirst(mine, ({ status }) => status.state !== "reviewed"),
    () => Arr.last(mine)
  );
};

export const openOf = (found: Entry | undefined): Entry | undefined =>
  found?.status.state === "open" ? found : undefined;

export const canSuggest = (found: Entry | undefined): boolean =>
  found?.status.state !== "frozen";
