import { useEffect, useRef } from "react";

/** On a phone, results sit below the query and out of sight, so scroll there. */
export function useScrollToOnPhone() {
  const target = useRef<HTMLElement>(null);
  useEffect(() => {
    if (window.matchMedia("(max-width: 720px)").matches) target.current?.scrollIntoView();
  }, []);
  return target;
}
