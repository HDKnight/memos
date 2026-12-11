import { renderHook } from "@testing-library/react";
import { describe, expect, test } from "vitest";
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
