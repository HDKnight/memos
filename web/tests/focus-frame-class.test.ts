import { describe, expect, test } from "vitest";
import { focusFrameClassName } from "@/components/MemoEditor/edit/constants";

const classesOf = (className: string) => className.split(/\s+/);

describe("focusFrameClassName", () => {
  test.each(["rich", "source", "preview"] as const)("keeps the reading width in %s", (mode) => {
    const classes = classesOf(focusFrameClassName(mode));
    expect(classes).toContain("max-w-3xl");
    expect(classes).not.toContain("max-w-6xl");
  });

  test("widens the frame so split has room for both panes", () => {
    const classes = classesOf(focusFrameClassName("split"));
    expect(classes).toContain("max-w-6xl");
    expect(classes).not.toContain("max-w-3xl");
  });
});
