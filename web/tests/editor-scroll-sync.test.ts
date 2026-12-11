import { describe, expect, test } from "vitest";
import { syncScrollPosition } from "@/components/MemoEditor/edit/hooks/useScrollSync";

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
