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

  test("names the preview shortcut on the preview button", () => {
    renderSwitch();
    expect(screen.getByRole("button", { name: "editor.view-mode.preview" })).toHaveAttribute(
      "aria-keyshortcuts",
      "Control+Alt+P Meta+Alt+P",
    );
  });

  describe("when the composer is too narrow for split", () => {
    const openMenu = () => fireEvent.click(screen.getByRole("button", { name: "editor.view-mode.label: editor.view-mode.source" }));

    test("collapses into one button that names the current mode", () => {
      renderSwitch({ mode: "source", canSplit: false });
      expect(screen.getAllByRole("button")).toHaveLength(1);
      expect(screen.queryByRole("group", { name: "editor.view-mode.label" })).toBeNull();
    });

    test("lists the four modes with the current one chosen and split explained", () => {
      renderSwitch({ mode: "source", canSplit: false });
      openMenu();
      const items = screen.getAllByRole("menuitemradio");
      expect(items.map((item) => item.textContent)).toEqual([
        "editor.view-mode.live",
        "editor.view-mode.source",
        expect.stringContaining("editor.view-mode.split"),
        "editor.view-mode.preview",
      ]);
      expect(items[1]).toHaveAttribute("aria-checked", "true");
      expect(items[0]).toHaveAttribute("aria-checked", "false");
      expect(items[2]).toHaveAttribute("aria-disabled", "true");
      expect(items[2]).toHaveAccessibleDescription("editor.view-mode.split-too-narrow");
    });

    test("reports the chosen mode and ignores split", () => {
      const onChange = renderSwitch({ mode: "source", canSplit: false });
      openMenu();
      fireEvent.click(screen.getByRole("menuitemradio", { name: "editor.view-mode.split" }));
      expect(onChange).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("menuitemradio", { name: "editor.view-mode.preview" }));
      expect(onChange).toHaveBeenCalledWith("preview");
    });
  });
});
