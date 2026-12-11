import { buildFolderTree, type FolderNode, isDescendantOrSelf } from "@/lib/folder-tree";
import type { Folder } from "@/types/proto/api/folder_service_pb";
import type { User } from "@/types/proto/api/user_service_pb";
import { canFileMemoIn } from "@/utils/user";

/** Where a drag hovers a row: its top quarter places before it, its bottom quarter after it, the middle moves into it. */
export type DropZone = "before" | "inside" | "after";

/** A drop onto a row, or onto the zone that ends the top level. */
export type FolderDropTarget = { folder: string; zone: DropZone } | "root";

/** A sibling whose position must be rewritten so the dropped folder fits between its neighbors. */
export interface SiblingOrderUpdate {
  name: string;
  sortOrder: number;
}

export interface FolderDropPlan {
  /** The new parent; undefined for the top level. */
  parent?: string;
  sortOrder: number;
  /** Siblings renumbered because the neighbors left no room; empty when only the dropped folder changes. */
  updates: SiblingOrderUpdate[];
}

/** The zone at `offsetY` pixels from the top of a row `height` pixels tall. */
export const dropZoneAt = (offsetY: number, height: number): DropZone => {
  if (height <= 0) return "inside";
  if (offsetY < height / 4) return "before";
  if (offsetY >= (height * 3) / 4) return "after";
  return "inside";
};

interface Placement {
  node: FolderNode;
  /** The parent shown in the tree; undefined at the top level, including for a folder whose parent is not in the list. */
  parent?: FolderNode;
}

const indexTree = (tree: FolderNode[]): Map<string, Placement> => {
  const placements = new Map<string, Placement>();
  const visit = (nodes: FolderNode[], parent?: FolderNode) => {
    for (const node of nodes) {
      placements.set(node.folder.name, { node, parent });
      visit(node.children, node);
    }
  };
  visit(tree);
  return placements;
};

/** The order to give a folder inserted at `index` among `siblings`, or a renumbered layer when there is no room. */
const orderAt = (siblings: Folder[], index: number): { sortOrder: number; updates: SiblingOrderUpdate[] } => {
  const previous = siblings[index - 1];
  const next = siblings[index];
  if (!previous && !next) return { sortOrder: 0, updates: [] };
  if (!next) return { sortOrder: previous.sortOrder + 1, updates: [] };
  if (!previous && next.sortOrder > 0) return { sortOrder: next.sortOrder - 1, updates: [] };
  if (previous && next.sortOrder - previous.sortOrder >= 2) {
    return { sortOrder: Math.floor((previous.sortOrder + next.sortOrder) / 2), updates: [] };
  }

  const updates: SiblingOrderUpdate[] = [];
  siblings.forEach((sibling, position) => {
    const sortOrder = position < index ? position : position + 1;
    if (sibling.sortOrder !== sortOrder) updates.push({ name: sibling.name, sortOrder });
  });
  return { sortOrder: index, updates };
};

/**
 * Where a dragged folder lands. Returns null for a drop the server would refuse (onto the folder
 * itself or a descendant, or into another place) and for one that leaves the folder where it is.
 */
export const planFolderDrop = (folders: readonly Folder[], sourceName: string, target: FolderDropTarget): FolderDropPlan | null => {
  const tree = buildFolderTree(folders);
  const placements = indexTree(tree);
  const source = placements.get(sourceName);
  if (!source) return null;

  let parent: FolderNode | undefined;
  let layer: FolderNode[];
  let index: number;
  if (target === "root") {
    parent = undefined;
    layer = tree;
    index = Number.POSITIVE_INFINITY;
  } else {
    const anchor = placements.get(target.folder);
    if (!anchor) return null;
    if (isDescendantOrSelf(folders, sourceName, target.folder)) return null;
    if ((anchor.node.folder.space || undefined) !== (source.node.folder.space || undefined)) return null;
    if (target.zone === "inside") {
      parent = anchor.node;
      layer = anchor.node.children;
      index = Number.POSITIVE_INFINITY;
    } else {
      parent = anchor.parent;
      layer = parent ? parent.children : tree;
      index = layer.findIndex((node) => node.folder.name === target.folder) + (target.zone === "after" ? 1 : 0);
    }
  }

  const currentIndex = layer.findIndex((node) => node.folder.name === sourceName);
  const siblings = layer.filter((node) => node.folder.name !== sourceName).map((node) => node.folder);
  if (currentIndex !== -1 && currentIndex < index) index -= 1;
  index = Math.min(index, siblings.length);

  const parentName = parent?.folder.name;
  if ((source.node.folder.parent || undefined) === parentName && currentIndex === index) return null;

  return { parent: parentName, ...orderAt(siblings, index) };
};

/** A memo being dragged onto a folder. */
export interface MemoDropSource {
  creator: string;
  space?: string;
  folder?: string;
}

/** Whether a memo may be dropped into `target`: a folder of the memo's own place that it is not in yet, by someone who may file it. */
export const canDropMemo = (memo: MemoDropSource, target: Folder, user: User | undefined): boolean => {
  const space = memo.space || undefined;
  if ((target.space || undefined) !== space) return false;
  if (memo.folder === target.name) return false;
  return canFileMemoIn(memo, space, user);
};
