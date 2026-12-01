import { useEffect, useEffectEvent } from "react";

const maxFrameSeconds = 0.05;

export const useFrameClock = ({
  advance,
  playing,
}: {
  readonly advance: (seconds: number) => void;
  readonly playing: boolean;
}) => {
  const onFrame = useEffectEvent(advance);

  useEffect(() => {
    let last = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const seconds = Math.min(maxFrameSeconds, (now - last) / 1000);

      last = now;
      onFrame(seconds);
      frame = requestAnimationFrame(tick);
    };

    if (playing) {
      frame = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(frame);
    };
  }, [playing]);
};
