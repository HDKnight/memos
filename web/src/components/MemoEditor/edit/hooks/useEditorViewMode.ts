import type { EditorMode } from "@usememos/editor";
import { useCallback, useState } from "react";
import type { EditorViewMode } from "../types";

type SessionMode = Extract<EditorViewMode, "split" | "preview">;

const isSessionMode = (mode: EditorViewMode): mode is SessionMode => mode === "split" || mode === "preview";

const editorModeOf = (mode: EditorViewMode, fallback: EditorMode): EditorMode => {
  if (mode === "rich") return "rich";
  if (mode === "source" || mode === "split") return "source";
  return fallback;
};

/**
 * The composer's view mode. Rich and source are the account's saved preference;
 * split and preview belong to this editing session and are never saved.
 */
export const useEditorViewMode = (persisted: EditorMode, persist: (mode: EditorMode) => void) => {
  const [sessionMode, setSessionMode] = useState<SessionMode | null>(null);
  const [beforePreview, setBeforePreview] = useState<EditorViewMode | null>(null);
  const mode: EditorViewMode = sessionMode ?? persisted;

  const setMode = useCallback(
    (next: EditorViewMode) => {
      if (next === "preview" && mode !== "preview") setBeforePreview(mode);
      if (isSessionMode(next)) {
        setSessionMode(next);
        return;
      }
      setSessionMode(null);
      if (next !== persisted) persist(next);
    },
    [mode, persisted, persist],
  );

  const resetToPersisted = useCallback(() => setSessionMode(null), []);

  const togglePreview = useCallback(() => {
    setMode(mode === "preview" ? (beforePreview ?? persisted) : "preview");
  }, [beforePreview, mode, persisted, setMode]);

  const editorMode = editorModeOf(mode === "preview" ? (beforePreview ?? persisted) : mode, persisted);

  return { mode, editorMode, setMode, resetToPersisted, togglePreview };
};
