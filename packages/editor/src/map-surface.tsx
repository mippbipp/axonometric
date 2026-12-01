import { useEffect, useEffectEvent, useRef } from "react";
import type { ReactNode } from "react";

import { useSelection } from "./selection-context.ts";

export function MapSurface({ children }: { readonly children: ReactNode }) {
  const { inside, select } = useSelection();
  const ref = useRef<HTMLDivElement>(null);

  const onClick = useEffectEvent((event: MouseEvent) => {
    if (
      inside === null &&
      !event.shiftKey &&
      event.target instanceof Element &&
      event.target.closest("button, [role='button'], a, input") === null
    ) {
      select(null);
    }
  });

  useEffect(() => {
    const element = ref.current;

    element?.addEventListener("click", onClick);

    return () => {
      element?.removeEventListener("click", onClick);
    };
  }, []);

  return (
    <div
      className="relative min-w-0 flex-1 overflow-hidden"
      data-map-surface
      ref={ref}
    >
      {children}
    </div>
  );
}
