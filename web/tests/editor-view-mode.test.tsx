import { act, renderHook } from "@testing-library/react";
import type { EditorMode } from "@usememos/editor";
import { describe, expect, test, vi } from "vitest";
import { useEditorViewMode } from "@/components/MemoEditor/edit/hooks/useEditorViewMode";

const setup = (persisted: EditorMode = "rich") => {
  const persist = vi.fn();
  const hook = renderHook(({ value, canSplit }) => useEditorViewMode(value, persist, canSplit), {
    initialProps: { value: persisted, canSplit: true },
  });
  return { persist, hook };
};

describe("useEditorViewMode", () => {
  test.each(["rich", "source"] as const)("starts in the saved editing mode (%s)", (persisted) => {
    const { hook } = setup(persisted);
    expect(hook.result.current.mode).toBe(persisted);
    expect(hook.result.current.editorMode).toBe(persisted);
  });

  test("saves rich and source as the account preference", () => {
    const { hook, persist } = setup("rich");
    act(() => hook.result.current.setMode("source"));
    expect(persist).toHaveBeenCalledWith("source");
  });

  test("keeps split and preview to this session and never saves them", () => {
    const { hook, persist } = setup("rich");
    act(() => hook.result.current.setMode("split"));
    expect(hook.result.current.mode).toBe("split");
    expect(hook.result.current.editorMode).toBe("source");
    act(() => hook.result.current.setMode("preview"));
    expect(hook.result.current.mode).toBe("preview");
    expect(persist).not.toHaveBeenCalled();
  });

  test("leaving split for the saved mode does not write the preference again", () => {
    const { hook, persist } = setup("rich");
    act(() => hook.result.current.setMode("split"));
    act(() => hook.result.current.setMode("rich"));
    expect(hook.result.current.mode).toBe("rich");
    expect(persist).not.toHaveBeenCalled();
  });

  test("a fresh session opens in the saved mode again", () => {
    const persist = vi.fn();
    const first = renderHook(() => useEditorViewMode("source", persist, true));
    act(() => first.result.current.setMode("preview"));
    first.unmount();
    const second = renderHook(() => useEditorViewMode("source", persist, true));
    expect(second.result.current.mode).toBe("source");
  });

  test("togglePreview returns to the mode it left, including split", () => {
    const { hook } = setup("rich");
    act(() => hook.result.current.setMode("split"));
    act(() => hook.result.current.togglePreview());
    expect(hook.result.current.mode).toBe("preview");
    expect(hook.result.current.editorMode).toBe("source");
    act(() => hook.result.current.togglePreview());
    expect(hook.result.current.mode).toBe("split");
  });

  test("resetToPersisted drops a session-only mode without saving", () => {
    const { hook, persist } = setup("rich");
    act(() => hook.result.current.setMode("split"));
    act(() => hook.result.current.resetToPersisted());
    expect(hook.result.current.mode).toBe("rich");
    expect(persist).not.toHaveBeenCalled();
  });

  test("leaving preview goes to the saved mode when split no longer fits", () => {
    const { hook, persist } = setup("rich");
    act(() => hook.result.current.setMode("split"));
    act(() => hook.result.current.togglePreview());
    hook.rerender({ value: "rich", canSplit: false });
    act(() => hook.result.current.togglePreview());
    expect(hook.result.current.mode).toBe("rich");
    expect(hook.result.current.editorMode).toBe("rich");
    expect(persist).not.toHaveBeenCalled();
  });

  test("split is refused while it does not fit", () => {
    const { hook, persist } = setup("source");
    hook.rerender({ value: "source", canSplit: false });
    act(() => hook.result.current.setMode("split"));
    expect(hook.result.current.mode).toBe("source");
    expect(persist).not.toHaveBeenCalled();
  });

  test("resetToPersisted forgets where preview was entered from", () => {
    const { hook } = setup("rich");
    act(() => hook.result.current.setMode("split"));
    act(() => hook.result.current.setMode("preview"));
    act(() => hook.result.current.resetToPersisted());
    expect(hook.result.current.mode).toBe("rich");
    expect(hook.result.current.editorMode).toBe("rich");
  });
});
