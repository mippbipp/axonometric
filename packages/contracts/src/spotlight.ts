import { Array as Arr, Option } from "effect";

import type { ChapterStop } from "./chapters.ts";
import type { Hop, MapData } from "./map-data.ts";

export type SpotlightTarget =
  | { readonly id: string; readonly kind: "hop" }
  | { readonly id: string; readonly kind: "structure" };

interface SpotlightChoice {
  readonly drawing?: DrawingHop | null | undefined;
  readonly hovered: SpotlightTarget | null;
  readonly pinned: SpotlightTarget | null;
  readonly play: ReadonlyArray<string> | "all";
}

export interface DrawingHop {
  readonly from: string;
  readonly over: string | null;
}

/**
 * The hops, and the structures at their ends, that are drawn at full
 * strength. Every other drawn hop and structure fades.
 */
export interface Spotlight {
  readonly hops: ReadonlySet<string>;
  readonly structures: ReadonlySet<string>;
}

const spotlightOfHops = (
  hops: ReadonlyArray<Hop>,
  alsoStructures: ReadonlyArray<string> = []
): Spotlight => ({
  hops: new Set(Arr.map(hops, ({ id }) => id)),
  structures: new Set([
    ...alsoStructures,
    ...Arr.flatMap(hops, ({ from, to }) => [from, to]),
  ]),
});

const spotlightOf = ({
  data,
  drawing = null,
  hovered,
  pinned,
  play,
  revealed,
}: SpotlightChoice & {
  readonly data: Pick<MapData, "hops">;
  readonly revealed: ReadonlySet<string>;
}): Spotlight | null => {
  const drawn = Arr.filter(
    data.hops,
    ({ from, to }) => revealed.has(from) && revealed.has(to)
  );

  const ofTarget = (target: SpotlightTarget | null): Spotlight | null => {
    if (target === null) {
      return null;
    }

    if (target.kind === "hop") {
      const found = Arr.findFirst(drawn, ({ id }) => id === target.id);

      return Option.isSome(found) ? spotlightOfHops([found.value]) : null;
    }

    return revealed.has(target.id)
      ? spotlightOfHops(
          Arr.filter(
            drawn,
            ({ from, to }) => from === target.id || to === target.id
          ),
          [target.id]
        )
      : null;
  };

  const ofPlay = (): Spotlight | null => {
    if (play === "all") {
      return null;
    }

    const played = new Set(play);
    const hops = Arr.filter(drawn, ({ id }) => played.has(id));

    return hops.length === 0 ? null : spotlightOfHops(hops);
  };

  const ofDrawing = (): Spotlight | null =>
    drawing === null
      ? null
      : {
          hops: new Set(),
          structures: new Set(
            Arr.filter(
              [drawing.from, drawing.over ?? ""],
              (id) => id !== "" && revealed.has(id)
            )
          ),
        };

  return ofDrawing() ?? ofTarget(hovered) ?? ofTarget(pinned) ?? ofPlay();
};

/** What the last chapter's flow picker has chosen to play. */
export type FlowChoice =
  | { readonly kind: "chapter" }
  | { readonly id: string; readonly kind: "flow" }
  | { readonly kind: "all" };

/**
 * What a chapter plays before anyone uses the flow picker: its own hops, or
 * every flow when it's the last chapter and plays none.
 */
export const defaultFlowChoice = ({
  data,
  isLast,
  stop,
}: {
  readonly data: Pick<MapData, "flows">;
  readonly isLast: boolean;
  readonly stop: Pick<ChapterStop, "plays">;
}): FlowChoice =>
  isLast && stop.plays.length === 0 && data.flows.length > 0
    ? { kind: "all" }
    : { kind: "chapter" };

/**
 * The hops a flow choice plays, for the spotlight: the chapter's hops, one
 * flow's, or `"all"` for every flow, which fades nothing.
 */
export const playedHopsOf = ({
  choice,
  data,
  stop,
}: {
  readonly choice: FlowChoice;
  readonly data: Pick<MapData, "flows">;
  readonly stop: Pick<ChapterStop, "plays">;
}): ReadonlyArray<string> | "all" => {
  if (choice.kind === "all") {
    return "all";
  }

  if (choice.kind === "chapter") {
    return stop.plays;
  }

  return Arr.findFirst(data.flows, (flow) => flow.id === choice.id).pipe(
    Option.map((flow) => flow.hops),
    Option.getOrElse((): ReadonlyArray<string> => [])
  );
};

/**
 * The spotlight of a chapter and flow choice, with what is hovered and
 * pinned. The page calls it with what the pointer is on and what is pinned;
 * a file, which has neither, passes `null` for both. Every spotlight, on the
 * page or in a file, comes from this one call.
 */
export const chapterSpotlightOf = ({
  choice,
  data,
  drawing = null,
  hovered,
  pinned,
  stop,
}: {
  readonly choice: FlowChoice;
  readonly data: Pick<MapData, "hops" | "flows">;
  readonly drawing?: DrawingHop | null | undefined;
  readonly hovered: SpotlightTarget | null;
  readonly pinned: SpotlightTarget | null;
  readonly stop: Pick<ChapterStop, "revealed" | "plays">;
}): Spotlight | null =>
  spotlightOf({
    data,
    drawing,
    hovered,
    pinned,
    play: playedHopsOf({ choice, data, stop }),
    revealed: stop.revealed,
  });

/**
 * The spotlight of the chapter and flow choice alone, with nothing hovered or
 * pinned. Hop labels follow it.
 */
export const playSpotlightOf = ({
  choice,
  data,
  stop,
}: {
  readonly choice: FlowChoice;
  readonly data: Pick<MapData, "hops" | "flows">;
  readonly stop: Pick<ChapterStop, "revealed" | "plays">;
}): Spotlight | null =>
  chapterSpotlightOf({ choice, data, hovered: null, pinned: null, stop });
