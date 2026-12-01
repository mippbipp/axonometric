import type { NoteTarget } from "@axonometric/contracts";
import { Match } from "effect";

export const noteTargetKey = (target: NoteTarget): string =>
  Match.value(target).pipe(
    Match.discriminatorsExhaustive("kind")({
      hop: ({ id }) => `hop:${id}`,
      spot: ({ x, y }) => `spot:${x},${y}`,
      structure: ({ id }) => `structure:${id}`,
    })
  );
