import type { DragEvent } from "react";
import type { MemoDropSource } from "@/lib/folder-drop";

/** Marks a drag that carries a memo; its data is the memo's name. */
export const MEMO_DRAG_TYPE = "application/x-memos-memo";

export interface DraggedMemo extends MemoDropSource {
  name: string;
  /** Files the memo into the folder it is dropped on; the card does it, so the update joins the memo's own queue. */
  fileInto: (folder: string) => Promise<unknown>;
}

// A drop target reads only the types while hovering, never the data, so the memo itself is kept here for the drag's length.
let current: DraggedMemo | undefined;

/** Starts carrying `memo`; the element keeps whatever else it drags (a link still drags its URL). */
export const startMemoDrag = (event: DragEvent<Element>, memo: DraggedMemo) => {
  event.dataTransfer.setData(MEMO_DRAG_TYPE, memo.name);
  current = memo;
};

export const endMemoDrag = () => {
  current = undefined;
};

/** The memo a drag carries, when it carries one started on this page. */
export const draggedMemo = (event: DragEvent<Element>): DraggedMemo | undefined =>
  event.dataTransfer.types.includes(MEMO_DRAG_TYPE) ? current : undefined;
