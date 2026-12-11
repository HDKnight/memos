import { type RefObject, useLayoutEffect, useState } from "react";

/** The content-box width, the box ResizeObserver's `contentRect` reports. */
const contentWidth = (element: HTMLElement) => {
  const style = getComputedStyle(element);
  return element.clientWidth - (Number.parseFloat(style.paddingLeft) || 0) - (Number.parseFloat(style.paddingRight) || 0);
};

/**
 * Whether the element is at least `minWidth` wide, tracked as it resizes. Measured before
 * the first paint, so what depends on it does not swap after the element appears.
 */
export const useElementWidthAtLeast = (ref: RefObject<HTMLElement | null>, minWidth: number) => {
  const [wide, setWide] = useState(false);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    setWide(contentWidth(element) >= minWidth);
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= minWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, minWidth]);

  return wide;
};
