import { act, render, screen } from "@testing-library/react";
import { forwardRef, useImperativeHandle, useRef } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { EditorContent } from "@/components/MemoEditor/edit/components/EditorContent";
import { createInitialState, EditorProvider, useEditorContext } from "@/components/MemoEditor/edit/state";
import type { EditorViewMode } from "@/components/MemoEditor/edit/types";

vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));
const focusEditor = vi.fn();

vi.mock("@/components/MemoEditor/edit/Editor", () => ({
  default: forwardRef<{ focus: () => void }, { mode: string }>((props, ref) => {
    const textareaRef = useRef<HTMLTextAreaElement>(null);
    useImperativeHandle(ref, () => ({
      focus: () => {
        focusEditor();
        textareaRef.current?.focus();
      },
    }));
    return <textarea ref={textareaRef} data-testid="editor" data-mode={props.mode} />;
  }),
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

let editor: ReturnType<typeof useEditorContext>;

function Harness({ viewMode }: { viewMode: EditorViewMode }) {
  editor = useEditorContext();
  return <EditorContent viewMode={viewMode} editorMode={viewMode === "rich" ? "rich" : "source"} onSubmit={vi.fn()} onFiles={vi.fn()} />;
}

const renderHarness = (viewMode: EditorViewMode, content = "") => {
  const state = createInitialState();
  state.content = content;
  const result = render(
    <EditorProvider initialEditorState={state}>
      <Harness viewMode={viewMode} />
    </EditorProvider>,
  );
  const switchTo = (mode: EditorViewMode) =>
    result.rerender(
      <EditorProvider initialEditorState={state}>
        <Harness viewMode={mode} />
      </EditorProvider>,
    );
  const type = (text: string) => act(() => editor.dispatch(editor.actions.updateContent(text)));
  return { switchTo, type };
};

afterEach(() => {
  vi.useRealTimers();
  focusEditor.mockClear();
});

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

  test("entering split shows the current draft at once", () => {
    vi.useFakeTimers();
    const { switchTo, type } = renderHarness("rich");
    type("Written in rich mode");
    switchTo("split");
    expect(screen.getByTestId("preview")).toHaveTextContent("Written in rich mode");
  });

  test("typing in split refreshes the preview after 150ms", () => {
    vi.useFakeTimers();
    const { type } = renderHarness("split", "first");
    type("second");
    act(() => vi.advanceTimersByTime(149));
    expect(screen.getByTestId("preview")).toHaveTextContent("first");
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId("preview")).toHaveTextContent("second");
  });

  test("focus follows the text into preview and back", () => {
    const { switchTo } = renderHarness("source", "# Hello");
    screen.getByTestId("editor").focus();

    switchTo("preview");
    expect(screen.getByTestId("preview").parentElement).toHaveFocus();

    switchTo("source");
    expect(focusEditor).toHaveBeenCalledOnce();
    expect(screen.getByTestId("editor")).toHaveFocus();
  });

  test("leaves focus alone when it is outside the composer", () => {
    const { switchTo } = renderHarness("source", "# Hello");
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();

    switchTo("preview");
    expect(button).toHaveFocus();
    switchTo("source");
    expect(button).toHaveFocus();
    expect(focusEditor).not.toHaveBeenCalled();
    button.remove();
  });
});
