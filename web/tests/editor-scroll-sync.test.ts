import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { syncScrollPosition, useScrollSync } from "@/components/MemoEditor/edit/hooks/useScrollSync";

const box = (scrollHeight: number, clientHeight: number, scrollTop = 0) => {
  const el = document.createElement("div");
  Object.defineProperty(el, "scrollHeight", { value: scrollHeight });
  Object.defineProperty(el, "clientHeight", { value: clientHeight });
  el.scrollTop = scrollTop;
  return el;
};

describe("syncScrollPosition", () => {
  test("moves the other pane to the same fraction of its scroll range", () => {
    const from = box(1100, 100, 500);
    const to = box(2100, 100);
    syncScrollPosition(from, to);
    expect(to.scrollTop).toBe(1000);
  });

  test("leaves the other pane alone when the source cannot scroll", () => {
    const from = box(100, 100, 0);
    const to = box(2100, 100, 40);
    syncScrollPosition(from, to);
    expect(to.scrollTop).toBe(40);
  });
});

describe("useScrollSync", () => {
  const scroll = (el: HTMLElement, top: number) => {
    el.scrollTop = top;
    el.dispatchEvent(new Event("scroll"));
  };

  test("follows a real scroll after a write that did not move the other pane", () => {
    const a = box(1100, 100);
    const b = box(2100, 100);
    renderHook(() =>
      useScrollSync(
        () => a,
        () => b,
        true,
      ),
    );
    // b is already at the top, so following a to the top writes nothing and b fires no scroll event.
    scroll(a, 0);
    scroll(b, 1000);
    expect(a.scrollTop).toBe(500);
  });

  test("lines the second pane up with the first as soon as it is enabled", () => {
    const a = box(1100, 100, 500);
    const b = box(2100, 100);
    renderHook(() =>
      useScrollSync(
        () => a,
        () => b,
        true,
      ),
    );
    expect(b.scrollTop).toBe(1000);
    // The alignment's own scroll event must not move the first pane back.
    b.dispatchEvent(new Event("scroll"));
    expect(a.scrollTop).toBe(500);
  });

  describe("as the second pane's content renders", () => {
    let observed: { callback: () => void; targets: Element[]; disconnect: ReturnType<typeof vi.fn> }[] = [];
    beforeEach(() => {
      observed = [];
      vi.stubGlobal(
        "ResizeObserver",
        class {
          targets: Element[] = [];
          disconnect = vi.fn();
          constructor(callback: () => void) {
            observed.push({ callback, targets: this.targets, disconnect: this.disconnect });
          }
          observe(target: Element) {
            this.targets.push(target);
          }
          unobserve() {}
        },
      );
    });
    afterEach(() => vi.unstubAllGlobals());

    /** A pane whose scroll height can grow, holding one content element. */
    const growingBox = (clientHeight: number) => {
      const el = document.createElement("div");
      let scrollHeight = clientHeight;
      Object.defineProperty(el, "scrollHeight", { get: () => scrollHeight });
      Object.defineProperty(el, "clientHeight", { value: clientHeight });
      el.append(document.createElement("div"));
      return { el, grow: (next: number) => (scrollHeight = next) };
    };

    test("realigns once the content has a height", () => {
      const a = box(1100, 100, 500);
      const b = growingBox(100);
      renderHook(() =>
        useScrollSync(
          () => a,
          () => b.el,
          true,
        ),
      );
      expect(b.el.scrollTop).toBe(0);
      expect(observed[0].targets).toEqual([b.el.firstElementChild]);

      b.grow(2100);
      observed[0].callback();
      expect(b.el.scrollTop).toBe(1000);
      // The realignment's own scroll event must not move the first pane.
      b.el.dispatchEvent(new Event("scroll"));
      expect(a.scrollTop).toBe(500);
    });

    test("follows a content element that replaces the first", async () => {
      const a = box(1100, 100, 500);
      const b = growingBox(100);
      renderHook(() =>
        useScrollSync(
          () => a,
          () => b.el,
          true,
        ),
      );
      const rendered = document.createElement("div");
      b.grow(2100);
      b.el.replaceChildren(rendered);
      await new Promise((resolve) => setTimeout(resolve));
      expect(observed[0].targets).toContain(rendered);
      expect(b.el.scrollTop).toBe(1000);
    });

    test("stops observing when disabled", () => {
      const a = box(1100, 100, 500);
      const b = growingBox(100);
      const { rerender } = renderHook(
        ({ enabled }) =>
          useScrollSync(
            () => a,
            () => b.el,
            enabled,
          ),
        { initialProps: { enabled: true } },
      );
      rerender({ enabled: false });
      expect(observed[0].disconnect).toHaveBeenCalled();
    });
  });

  test("ignores the scroll event its own write causes", () => {
    const a = box(1100, 100);
    const b = box(2100, 100);
    renderHook(() =>
      useScrollSync(
        () => a,
        () => b,
        true,
      ),
    );
    scroll(a, 500);
    expect(b.scrollTop).toBe(1000);
    a.scrollTop = 0;
    b.dispatchEvent(new Event("scroll"));
    expect(a.scrollTop).toBe(0);
  });
});
