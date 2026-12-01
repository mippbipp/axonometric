import type { Placement, StructureChange } from "@axonometric/contracts";

import type { Draft } from "./place-context.ts";

export const addChangeOf = ({
  draft,
  id,
  spot,
}: {
  readonly draft: Draft;
  readonly id: (name: string) => string;
  readonly spot: Placement | null;
}): StructureChange | undefined => {
  const name = draft.name.trim();

  return spot === null || name === ""
    ? undefined
    : {
        action: "add",
        at: spot,
        structure: {
          group: draft.group,
          id: id(name),
          name,
          shape: draft.shape,
          status: draft.status,
        },
      };
};

export const previewId = (): string => "draft-structure";

export { newProvisionalId as sentId } from "@axonometric/contracts";
