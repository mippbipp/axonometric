import type { Spotlight } from "@axonometric/contracts";

export interface Fading {
  readonly hop: (id: string) => boolean | undefined;
  readonly structure: (id: string) => boolean | undefined;
}

export const fadingOf = (spotlight: Spotlight | null | undefined): Fading =>
  spotlight === null || spotlight === undefined
    ? { hop: () => {}, structure: () => {} }
    : {
        hop: (id) => !spotlight.hops.has(id),
        structure: (id) => !spotlight.structures.has(id),
      };

export interface FadeAttributes {
  readonly "data-faded": boolean | undefined;
  readonly opacity: number | undefined;
}

export const fadeAttributes = ({
  faded,
  strength,
}: {
  readonly faded: boolean | undefined;
  readonly strength: number;
}): FadeAttributes => ({
  "data-faded": faded,
  opacity: faded === true ? strength : undefined,
});
