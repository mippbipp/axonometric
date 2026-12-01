import { textZoomOf } from "@axonometric/contracts";
import type {
  Camera,
  CanvasSize,
  GroundProjection,
} from "@axonometric/contracts";
import { Button } from "@axonometric/ui/components/button";
import { PannableCanvas } from "@axonometric/ui/components/pannable-canvas";
import type { PannableCanvasApi } from "@axonometric/ui/components/pannable-canvas";
import { WithTooltip } from "@axonometric/ui/components/tooltip";
import type { ReactNode } from "react";
import { useCallback, useLayoutEffect, useRef } from "react";

import { uiControlClass } from "./control-class.ts";

const zoomStep = 1.25;

const limitsFor = (fitScale: number) => ({
  max: Math.max(fitScale, 1) * 4,
  min: Math.min(fitScale, 1) / 2,
});

const reprojected = ({
  camera,
  next,
  previous,
  size,
}: {
  readonly camera: Camera;
  readonly next: GroundProjection;
  readonly previous: GroundProjection;
  readonly size: CanvasSize;
}): Camera => {
  const middle = previous.toGround({
    sx: (size.width / 2 - camera.x) / camera.zoom,
    sy: (size.height / 2 - camera.y) / camera.zoom,
  });

  const scale = (camera.zoom * previous.unit) / next.unit;
  const at = next.toScreen(middle);

  return {
    x: size.width / 2 - at.sx * scale,
    y: size.height / 2 - at.sy * scale,
    zoom: scale,
  };
};

const claims = (event: PointerEvent) =>
  event.shiftKey ||
  (event.target instanceof Element &&
    event.target.closest(
      "[data-structure], [data-packet], [data-resize-handle], [data-edge-handle], [data-route-segment], [data-zone-title-hit]"
    ) !== null);

export function Viewport({
  children,
  fit,
  fitKey = "",
  ground,
  onTextZoom,
  title,
}: {
  readonly children: ReactNode;
  readonly fit: (size: CanvasSize) => Camera;
  readonly fitKey?: string;
  readonly ground?: GroundProjection | undefined;
  readonly onTextZoom?: ((zoom: number) => void) | undefined;
  readonly title: string;
}) {
  const canvas = useRef<PannableCanvasApi>(null);
  const textZoom = useRef<number | undefined>(undefined);
  const fittedFor = useRef<string | undefined>(undefined);
  const projectedBy = useRef(ground);

  const hearTextZoom = useRef(onTextZoom);

  useLayoutEffect(() => {
    hearTextZoom.current = onTextZoom;
  });

  const hearCamera = useCallback((camera: Camera) => {
    const zoom = textZoomOf(camera.zoom);

    if (zoom !== textZoom.current) {
      textZoom.current = zoom;
      hearTextZoom.current?.(zoom);
    }
  }, []);

  useLayoutEffect(() => {
    const previous = projectedBy.current;
    const api = canvas.current;

    projectedBy.current = ground;

    if (
      previous === undefined ||
      ground === undefined ||
      previous === ground ||
      api === null
    ) {
      return;
    }

    api.reframe(
      reprojected({
        camera: api.viewport.get(),
        next: ground,
        previous,
        size: api.size(),
      }),
      (api.fitScale() * previous.unit) / ground.unit
    );
  }, [ground]);

  useLayoutEffect(() => {
    if (fittedFor.current !== fitKey) {
      fittedFor.current = fitKey;
      canvas.current?.fit();
    }
  }, [fitKey]);

  const zoomBy = (factor: number, event: Event) => {
    canvas.current?.viewport.zoomBy(factor, undefined, {
      event,
      reason: "zoom-key",
    });
  };

  return (
    <PannableCanvas
      claims={claims}
      controls={
        <>
          <WithTooltip
            control={
              <Button
                aria-label="Zoom in"
                className={uiControlClass}
                onClick={(event) => {
                  zoomBy(zoomStep, event.nativeEvent);
                }}
              >
                +
              </Button>
            }
          >
            Zoom in (+)
          </WithTooltip>
          <WithTooltip
            control={
              <Button
                aria-label="Zoom out"
                className={uiControlClass}
                onClick={(event) => {
                  zoomBy(1 / zoomStep, event.nativeEvent);
                }}
              >
                −
              </Button>
            }
          >
            Zoom out (-)
          </WithTooltip>
          <WithTooltip
            control={
              <Button
                className={uiControlClass}
                onClick={(event) => {
                  canvas.current?.fit({
                    event: event.nativeEvent,
                    reason: "zoom-key",
                  });
                }}
              >
                Zoom to fit
              </Button>
            }
          >
            Zoom to fit (0)
          </WithTooltip>
        </>
      }
      fit={fit}
      limits={limitsFor}
      onCameraChange={hearCamera}
      ref={canvas}
      title={title}
    >
      {children}
    </PannableCanvas>
  );
}
