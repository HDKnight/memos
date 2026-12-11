import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { EditorViewModeSwitch } from "@/components/MemoEditor/edit/Toolbar/EditorViewModeSwitch";
import type { EditorViewModeControl } from "@/components/MemoEditor/edit/types";

vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));

const renderSwitch = (control: Partial<EditorViewModeControl> = {}) => {
  const onChange = vi.fn();
  render(<EditorViewModeSwitch control={{ mode: "rich", canSplit: true, onChange, ...control }} />);
  return onChange;
};

describe("EditorViewModeSwitch", () => {
  test("offers the four modes in order and marks the current one", () => {
    renderSwitch({ mode: "source" });
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
      "editor.view-mode.live",
      "editor.view-mode.source",
      "editor.view-mode.split",
      "editor.view-mode.preview",
    ]);
    expect(screen.getByRole("button", { name: "editor.view-mode.source" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "editor.view-mode.live" })).toHaveAttribute("aria-pressed", "false");
  });

  test("reports the chosen mode", () => {
    const onChange = renderSwitch();
    fireEvent.click(screen.getByRole("button", { name: "editor.view-mode.preview" }));
    expect(onChange).toHaveBeenCalledWith("preview");
  });

  test("blocks split when the composer is too narrow", () => {
    const onChange = renderSwitch({ canSplit: false });
    const split = screen.getByRole("button", { name: "editor.view-mode.split" });
    expect(split).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(split);
    expect(onChange).not.toHaveBeenCalled();
  });
});
