import { useEffect } from "react";

export const syncScrollPosition = (from: HTMLElement, to: HTMLElement) => {
  const range = from.scrollHeight - from.clientHeight;
  if (range <= 0) return;
  to.scrollTop = (from.scrollTop / range) * (to.scrollHeight - to.clientHeight);
};

/**
 * Keeps two scroll panes at the same fraction of their range. Proportional, not line by line:
 * tall rendered blocks such as images or diagrams make the panes drift apart.
 */
export const useScrollSync = (getA: () => HTMLElement | null, getB: () => HTMLElement | null, enabled: boolean) => {
  useEffect(() => {
    if (!enabled) return;
    const a = getA();
    const b = getB();
    if (!a || !b) return;
    // A pane that is moved fires its own scroll event; skip it so the two do not echo.
    // A write that leaves the pane where it was fires nothing, so it must not arm the skip.
    let echo: HTMLElement | null = null;
    const follow = (from: HTMLElement, to: HTMLElement) => () => {
      if (echo === from) {
        echo = null;
        return;
      }
      const before = to.scrollTop;
      syncScrollPosition(from, to);
      if (to.scrollTop !== before) echo = to;
    };
    const onA = follow(a, b);
    const onB = follow(b, a);
    a.addEventListener("scroll", onA, { passive: true });
    b.addEventListener("scroll", onB, { passive: true });
    // Start aligned: the second pane opens where the first already is. Its content is still
    // rendering then, and grows as the text is typed, so realign whenever its size changes.
    onA();
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(onA);
    const observeContent = () => {
      for (const child of b.children) resizeObserver?.observe(child);
    };
    observeContent();
    // The content element itself can be replaced, e.g. the empty-draft note by the rendered memo.
    const mutationObserver =
      resizeObserver && typeof MutationObserver !== "undefined"
        ? new MutationObserver(() => {
            resizeObserver.disconnect();
            observeContent();
            onA();
          })
        : null;
    mutationObserver?.observe(b, { childList: true });
    return () => {
      a.removeEventListener("scroll", onA);
      b.removeEventListener("scroll", onB);
      resizeObserver?.disconnect();
      mutationObserver?.disconnect();
    };
  }, [enabled, getA, getB]);
};
