import { useDrawing } from "./drawing-context.ts";
import { frameAttributes } from "./look.ts";
import type { StructureFrameProps } from "./structure-drawing.ts";

export function FileFrame({
  children,
  faded,
  id,
  isNew,
  look,
  name,
  shape,
  status,
}: StructureFrameProps) {
  const { idOf } = useDrawing();

  return (
    <g
      data-new={isNew}
      data-shape={shape}
      data-status={status}
      data-structure={id}
      id={idOf("structure", id) ?? undefined}
      {...frameAttributes({ faded, look })}
    >
      <title>{name}</title>
      {children}
    </g>
  );
}
