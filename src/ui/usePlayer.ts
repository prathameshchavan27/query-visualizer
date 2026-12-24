import { useEffect, useRef, useState } from "react";

// A hidden tab stops drawing. Without a cap, the animation would leap ahead
// when the user comes back.
const MAX_FRAME_SECONDS = 0.1;

/** The choices in the Speed list. Each view decides how fast they are. */
export type Speed = "slow" | "normal" | "fast";

/** Moves a position from 0 to `total`, at `rate` steps per second. */
export function usePlayer(total: number, rate: number) {
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const [position, setPosition] = useState(calm ? total : 0);
  const [playing, setPlaying] = useState(!calm && total > 0);

  const latest = useRef(position);
  latest.current = position;

  useEffect(() => {
    if (!playing) return;
    let exact = latest.current;
    let previous: number | null = null;

    const tick = (now: number) => {
      const seconds = previous === null ? 0 : (now - previous) / 1000;
      previous = now;
      exact = Math.min(total, exact + Math.min(seconds, MAX_FRAME_SECONDS) * rate);
      setPosition(Math.floor(exact));
      if (exact >= total) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    let frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, rate, total]);

  return {
    position,
    playing,
    /** Starts, pauses, or replays from the beginning after the end. */
    toggle() {
      if (!playing && position >= total) setPosition(0);
      setPlaying(!playing);
    },
    /** Jumps to a position and pauses there. */
    seek(to: number) {
      setPlaying(false);
      setPosition(Math.max(0, Math.min(total, to)));
    },
  };
}
