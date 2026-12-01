import type {
  BatchItem,
  ItemStatus,
  ReviewEntry,
} from "@axonometric/contracts";
import { Array as Arr } from "effect";
import { dual } from "effect/Function";
import { createContext, use } from "react";

import type { ReviewOps } from "./served-store.ts";

export interface Review {
  readonly canWrite: boolean;
  readonly entries: ReadonlyArray<ReviewEntry>;
  readonly openText: number;
  readonly ops: ReviewOps;
  readonly replaces: Readonly<Record<string, string>>;
}

export const ReviewContext = createContext<Review | null>(null);

export const useReview = (): Review | null => use(ReviewContext);

export interface KindEntry<K extends BatchItem["kind"]> {
  readonly item: Extract<BatchItem, { kind: K }>;
  readonly status: ItemStatus;
}

export const isDismissed = ({ status }: ReviewEntry): boolean =>
  status.state === "reviewed" && status.dismissed;

const isOfKind = <K extends BatchItem["kind"]>(
  item: BatchItem,
  kind: K
): item is Extract<BatchItem, { kind: K }> => item.kind === kind;

export const entriesOfKind: {
  <K extends BatchItem["kind"]>(
    kind: K
  ): (entries: ReadonlyArray<ReviewEntry>) => ReadonlyArray<KindEntry<K>>;
  <K extends BatchItem["kind"]>(
    entries: ReadonlyArray<ReviewEntry>,
    kind: K
  ): ReadonlyArray<KindEntry<K>>;
} = dual(
  2,
  <K extends BatchItem["kind"]>(
    entries: ReadonlyArray<ReviewEntry>,
    kind: K
  ): ReadonlyArray<KindEntry<K>> =>
    Arr.flatMap(entries, (entry): ReadonlyArray<KindEntry<K>> => {
      const { item } = entry;

      return isOfKind(item, kind) && !isDismissed(entry)
        ? [{ item, status: entry.status }]
        : [];
    })
);

export const listedEntries = (
  entries: ReadonlyArray<ReviewEntry>
): ReadonlyArray<ReviewEntry> =>
  Arr.filter(
    entries,
    ({ item, status }) =>
      (item.kind !== "layout" || status.state !== "open") &&
      !(status.state === "reviewed" && status.dismissed)
  );
