import { assert } from "@effect/vitest";
import { Array as Arr, Option, Result, String as Str } from "effect";

import { freezeOpen, reviewPrompt } from "../src/index.ts";
import type {
  AcceptedItem,
  PartialNames,
  Proposals,
  Verdict,
} from "../src/index.ts";

export const unwrap = <A, E>(result: Result.Result<A, E>): A => {
  assert.isTrue(Result.isSuccess(result), JSON.stringify(Result.merge(result)));

  return Result.getOrThrow(result);
};

export const promptLines = (proposals: Proposals, names: PartialNames) => {
  const { batch } = unwrap(
    freezeOpen({ at: "2026-11-01T09:00:00.000Z", proposals })
  );

  return Str.split("\n")(reviewPrompt({ batch, home: "/maps/t", names }));
};

export const promptLine = (proposals: Proposals, names: PartialNames) =>
  Arr.findFirst(promptLines(proposals, names), Str.startsWith("- ")).pipe(
    Option.getOrThrow
  );

export const changedAs = (as: string): Verdict => ({
  as,
  reason: "Renamed.",
  verdict: "changed",
});

export const asOf = (entry: AcceptedItem) =>
  "as" in entry ? entry.as : undefined;

export const changedOf = (entry: AcceptedItem) =>
  "changed" in entry ? entry.changed : undefined;
