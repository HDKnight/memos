import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { EditorContent } from "@/components/MemoEditor/edit/components/EditorContent";
import { createInitialState, EditorProvider } from "@/components/MemoEditor/edit/state";
import type { EditorViewMode } from "@/components/MemoEditor/edit/types";

vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));
vi.mock("@/components/MemoEditor/edit/Editor", () => ({
  default: (props: { mode: string }) => <div data-testid="editor" data-mode={props.mode} />,
}));
vi.mock("@/components/MemoEditor/view/MemoContentView", () => ({
  MemoContentView: (props: { content: string }) => <div data-testid="preview">{props.content}</div>,
}));

const renderContent = (viewMode: EditorViewMode, content = "# Hello") => {
  const state = createInitialState();
  state.content = content;
  return render(
    <EditorProvider initialEditorState={state}>
      <EditorContent viewMode={viewMode} editorMode={viewMode === "rich" ? "rich" : "source"} onSubmit={vi.fn()} onFiles={vi.fn()} />
    </EditorProvider>,
  );
};

describe("EditorContent view modes", () => {
  test.each(["rich", "source"] as const)("%s shows only the editor", (mode) => {
    renderContent(mode);
    expect(screen.getByTestId("editor")).toHaveAttribute("data-mode", mode);
    expect(screen.getByTestId("editor")).toBeVisible();
    expect(screen.queryByTestId("preview")).toBeNull();
  });

  test("split shows the source editor beside the preview", () => {
    renderContent("split");
    expect(screen.getByTestId("editor")).toHaveAttribute("data-mode", "source");
    expect(screen.getByTestId("editor")).toBeVisible();
    expect(screen.getByTestId("preview")).toHaveTextContent("# Hello");
  });

  test("preview keeps the editor mounted but hidden", () => {
    renderContent("preview");
    expect(screen.getByTestId("editor").closest("[hidden]")).not.toBeNull();
    expect(screen.getByTestId("preview")).toHaveTextContent("# Hello");
  });

  test("an empty draft says there is nothing to preview", () => {
    renderContent("preview", "  ");
    expect(screen.getByText("editor.view-mode.preview-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("preview")).toBeNull();
  });
});
