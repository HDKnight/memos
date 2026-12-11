import type { EditorMode } from "@usememos/editor";
import { useCallback, useState } from "react";
import type { EditorViewMode } from "../types";

type SessionMode = Extract<EditorViewMode, "split" | "preview">;
type EditingMode = Exclude<EditorViewMode, "preview">;

const isSessionMode = (mode: EditorViewMode): mode is SessionMode => mode === "split" || mode === "preview";

const editorModeOf = (mode: EditingMode): EditorMode => (mode === "rich" ? "rich" : "source");

/**
 * The composer's view mode. Rich and source are the account's saved preference;
 * split and preview belong to this editing session and are never saved. Split is
 * only entered while `canSplit`; asking for it otherwise lands on the saved mode.
 */
export const useEditorViewMode = (persisted: EditorMode, persist: (mode: EditorMode) => void, canSplit: boolean) => {
  const [sessionMode, setSessionMode] = useState<SessionMode | null>(null);
  const [beforePreview, setBeforePreview] = useState<EditingMode | null>(null);
  const mode: EditorViewMode = sessionMode ?? persisted;

  const setMode = useCallback(
    (requested: EditorViewMode) => {
      const next = requested === "split" && !canSplit ? persisted : requested;
      if (next === "preview" && mode !== "preview") setBeforePreview(mode);
      if (isSessionMode(next)) {
        setSessionMode(next);
        return;
      }
      setSessionMode(null);
      if (next !== persisted) persist(next);
    },
    [canSplit, mode, persisted, persist],
  );

  const resetToPersisted = useCallback(() => {
    setSessionMode(null);
    setBeforePreview(null);
  }, []);

  const togglePreview = useCallback(() => {
    setMode(mode === "preview" ? (beforePreview ?? persisted) : "preview");
  }, [beforePreview, mode, persisted, setMode]);

  const editorMode = editorModeOf(mode === "preview" ? (beforePreview ?? persisted) : mode);

  return { mode, editorMode, setMode, resetToPersisted, togglePreview };
};
