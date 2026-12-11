import { forwardRef, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";
import { MemoContentView } from "../../view/MemoContentView";
import Editor from "../Editor";
import { useScrollSync } from "../hooks/useScrollSync";
import { useEditorContext, useEditorSelector } from "../state";
import type { EditorContentProps } from "../types";
import { attachmentOfLocalFile } from "../types/attachment";
import type { EditorController } from "../types/editorController";

const SPLIT_PREVIEW_DELAY_MS = 150;

// The editor itself is imported eagerly: the memo view needs it on every page, so
// splitting it would only make the composer paint empty for a beat. The session
// around it is what loads lazily (see MemoEditor.tsx).

/**
 * Hosts the Markdown Editor behind the EditorController contract, and the read-only
 * preview beside it or in its place. The Editor stays mounted in every mode so the
 * controller, caret and draft survive a switch.
 */
export const EditorContent = forwardRef<EditorController, EditorContentProps>(
  ({ placeholder, viewMode, editorMode, onSubmit, onFiles, onSuggestTags }, ref) => {
    const t = useTranslate();
    const { actions, dispatch } = useEditorContext();
    const content = useEditorSelector((s) => s.content);
    const isFocusMode = useEditorSelector((s) => s.ui.isFocusMode);
    const savedAttachments = useEditorSelector((s) => s.metadata.attachments);
    const localFiles = useEditorSelector((s) => s.localFiles);
    // An image placed in the text before it could upload is referred to by the ID it will
    // have, and resolves to its local bytes until then.
    const attachments = useMemo(
      () => [...savedAttachments, ...localFiles.flatMap((localFile) => attachmentOfLocalFile(localFile) ?? [])],
      [savedAttachments, localFiles],
    );

    const isSplit = viewMode === "split";
    const isPreview = viewMode === "preview";
    const [splitContent, setSplitContent] = useState(content);
    // Entering split shows the draft as it is now; only typing inside split is debounced.
    const [wasSplit, setWasSplit] = useState(isSplit);
    if (wasSplit !== isSplit) {
      setWasSplit(isSplit);
      if (isSplit) setSplitContent(content);
    }
    useEffect(() => {
      if (!isSplit) return;
      const timer = setTimeout(() => setSplitContent(content), SPLIT_PREVIEW_DELAY_MS);
      return () => clearTimeout(timer);
    }, [content, isSplit]);
    const previewContent = isSplit ? splitContent : content;

    const editorPaneRef = useRef<HTMLDivElement>(null);
    const previewPaneRef = useRef<HTMLDivElement>(null);
    const getEditorScroller = useCallback(() => editorPaneRef.current?.querySelector<HTMLElement>(".memo-editor-scroller") ?? null, []);
    const getPreviewScroller = useCallback(() => previewPaneRef.current, []);
    useScrollSync(getEditorScroller, getPreviewScroller, isSplit);

    const controllerRef = useRef<EditorController | null>(null);
    const setControllerRef = useCallback(
      (controller: EditorController | null) => {
        controllerRef.current = controller;
        if (typeof ref === "function") ref(controller);
        else if (ref) ref.current = controller;
      },
      [ref],
    );

    // Hiding or removing the focused pane drops focus to the body, where the
    // composer's shortcuts no longer reach; hand it to the pane now showing the text.
    // Focus elsewhere, such as on the toolbar switch, stays where it is.
    const wasPreviewRef = useRef(isPreview);
    useLayoutEffect(() => {
      if (wasPreviewRef.current === isPreview) return;
      wasPreviewRef.current = isPreview;
      const active = document.activeElement;
      const lost = !active || active === document.body;
      if (isPreview) {
        if (lost || editorPaneRef.current?.contains(active)) previewPaneRef.current?.focus();
      } else if (lost || previewPaneRef.current?.contains(active)) {
        controllerRef.current?.focus();
      }
    }, [isPreview]);

    const handleContentChange = (content: string) => {
      dispatch(actions.updateContent(content));
    };

    return (
      <div className={cn("relative flex w-full flex-1", isSplit ? "flex-row gap-4" : "flex-col", isFocusMode && "min-h-0")}>
        <div
          ref={editorPaneRef}
          hidden={isPreview}
          className={cn("flex min-w-0 flex-col", isSplit ? "flex-1 basis-0" : "w-full", isFocusMode && "min-h-0 flex-1")}
        >
          <Editor
            ref={setControllerRef}
            className="memo-editor-content"
            value={content}
            placeholder={placeholder || ""}
            isFocusMode={isFocusMode}
            mode={editorMode}
            attachments={attachments}
            onContentChange={handleContentChange}
            onSuggestTags={onSuggestTags}
            onFiles={onFiles}
            onSubmit={onSubmit}
          />
        </div>
        {(isSplit || isPreview) && (
          <div
            ref={previewPaneRef}
            tabIndex={-1}
            data-focus-mode={isFocusMode || undefined}
            className={cn("memo-editor-preview min-w-0 outline-none", isSplit ? "flex-1 basis-0 border-s border-mu-line ps-4" : "w-full")}
          >
            {previewContent.trim() ? (
              <MemoContentView content={previewContent} attachments={attachments} />
            ) : (
              <p className="mu-body text-mu-text-secondary">{t("editor.view-mode.preview-empty")}</p>
            )}
          </div>
        )}
      </div>
    );
  },
);

EditorContent.displayName = "EditorContent";
