import { cn } from "@/lib/utils";
import type { EditorViewMode } from "./types";

export const FOCUS_MODE_STYLES = {
  backdrop: "fixed inset-0 bg-mu-overlay backdrop-blur-sm z-(--mu-layer-overlay)",
  container: {
    base: "fixed z-50 w-auto max-w-3xl mx-auto border-mu-line h-auto overflow-y-auto pt-2 pb-4 sm:px-6",
    spacing: "top-2 left-2 right-2 bottom-2 sm:top-4 sm:left-4 sm:right-4 sm:bottom-4 md:top-8 md:left-8 md:right-8 md:bottom-8",
    /** Split puts source and preview side by side, each needing about the reading width. */
    split: "max-w-6xl",
  },
  /** The view transition name the session's frame carries while focus mode toggles (see editor.css). */
  transitionName: "memo-focus-mode",
} as const;

/** The focus-mode frame, widened while split. */
export const focusFrameClassName = (viewMode: EditorViewMode) =>
  cn(FOCUS_MODE_STYLES.container.base, FOCUS_MODE_STYLES.container.spacing, viewMode === "split" && FOCUS_MODE_STYLES.container.split);
