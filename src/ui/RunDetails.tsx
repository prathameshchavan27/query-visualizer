import type { ReactNode } from "react";
import type { Speed } from "./usePlayer";

// Remembered here because each run starts with a new view.
let lastOpen = false;

interface Props {
  speeds: Record<Speed, { label: string }>;
  speed: Speed;
  onSpeedChange: (speed: Speed) => void;
  /** The counters. */
  children: ReactNode;
}

/** The speed and the exact numbers, for those who want them. */
export function RunDetails({ speeds, speed, onSpeedChange, children }: Props) {
  return (
    <details open={lastOpen} onToggle={(event) => { lastOpen = event.currentTarget.open; }}>
      <summary>Show the details</summary>
      <label>
        Speed{" "}
        <select value={speed} onChange={(event) => onSpeedChange(event.target.value as Speed)}>
          {Object.entries(speeds).map(([key, { label }]) => (
            <option key={key} value={key}>{label}</option>
          ))}
        </select>
      </label>
      <dl className="counters">{children}</dl>
    </details>
  );
}
