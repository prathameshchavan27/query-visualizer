import { useEffect, useRef } from "react";

export const isPhone = () => window.matchMedia("(max-width: 720px)").matches;

/** On a phone, results sit below the query and out of sight, so scroll there. */
export function useScrollToOnPhone(enabled = true) {
  const target = useRef<HTMLElement>(null);
  useEffect(() => {
    if (enabled && isPhone()) target.current?.scrollIntoView();
    // Only when the results first appear, even if `enabled` changes later.
  }, []);
  return target;
}
