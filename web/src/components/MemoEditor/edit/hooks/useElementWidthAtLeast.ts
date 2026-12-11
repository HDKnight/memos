import { type RefObject, useEffect, useState } from "react";

/** Whether the element is at least `minWidth` wide, tracked as it resizes. False until measured. */
export const useElementWidthAtLeast = (ref: RefObject<HTMLElement | null>, minWidth: number) => {
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= minWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, minWidth]);

  return wide;
};
