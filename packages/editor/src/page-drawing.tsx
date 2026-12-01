import { frameAttributes } from "@axonometric/drawing";
import type { StructureFrameProps } from "@axonometric/drawing";
import { use } from "react";
import type { ReactNode } from "react";

import { BoxSelect } from "./box-select.tsx";
import { EdgeHandles } from "./edge-handles.tsx";
import { EditorViewContext } from "./editor-view.ts";
import { LayoutEditor } from "./layout-editor.tsx";
import { StructureTarget } from "./structure-target.tsx";

export function PageFrame({
  children,
  faded,
  id,
  isNew,
  look,
  shape,
  status,
}: StructureFrameProps) {
  return (
    <StructureTarget
      data-new={isNew}
      data-shape={shape}
      data-status={status}
      id={id}
      {...frameAttributes({ faded, look })}
    >
      {children}
    </StructureTarget>
  );
}

export function PageLayers({ children }: { readonly children: ReactNode }) {
  const editor = use(EditorViewContext);

  if (editor === null) {
    return children;
  }

  return (
    <>
      <BoxSelect
        placements={editor.placements}
        revealed={editor.revealed}
        view={editor.view}
      />
      <LayoutEditor placements={editor.placements} view={editor.view}>
        {children}
      </LayoutEditor>
      <EdgeHandles view={editor.view} />
    </>
  );
}
