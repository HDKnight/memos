import type { Folder } from "@/types/proto/api/folder_service_pb";

export interface FolderNode {
  folder: Folder;
  children: FolderNode[];
  depth: number;
}

const compareFolders = (left: Folder, right: Folder): number =>
  left.sortOrder - right.sortOrder || left.title.localeCompare(right.title) || left.name.localeCompare(right.name);

const indexByName = (folders: readonly Folder[]) => new Map(folders.map((folder) => [folder.name, folder]));

const pathFrom = (byName: ReadonlyMap<string, Folder>, name: string): Folder[] => {
  const path: Folder[] = [];
  const seen = new Set<string>();
  let current = byName.get(name);
  while (current && !seen.has(current.name)) {
    seen.add(current.name);
    path.unshift(current);
    current = current.parent ? byName.get(current.parent) : undefined;
  }
  return path;
};

/** Groups the server's flat list into a tree. A folder whose parent is not in the list (or sits in a cycle) is shown at the top level. */
export const buildFolderTree = (folders: readonly Folder[]): FolderNode[] => {
  const byName = indexByName(folders);
  const childrenOf = new Map<string, Folder[]>();
  const roots: Folder[] = [];

  for (const folder of folders) {
    const parent = folder.parent;
    const attached = parent && byName.has(parent) && !pathFrom(byName, parent).some((item) => item.name === folder.name);
    if (!attached) {
      roots.push(folder);
      continue;
    }
    const siblings = childrenOf.get(parent);
    if (siblings) siblings.push(folder);
    else childrenOf.set(parent, [folder]);
  }

  const build = (items: Folder[], depth: number): FolderNode[] =>
    [...items].sort(compareFolders).map((folder) => ({
      folder,
      depth,
      children: build(childrenOf.get(folder.name) ?? [], depth + 1),
    }));

  return build(roots, 0);
};

/** The chain from the top-level ancestor down to the folder itself; empty when the folder is unknown. */
export const folderPath = (folders: readonly Folder[], name: string): Folder[] => pathFrom(indexByName(folders), name);

/** The folder's path as people read it, `A / B`; undefined when the folder is not in the list. */
export const folderPathLabel = (folders: readonly Folder[], name: string): string | undefined => {
  const path = folderPath(folders, name);
  return path.length > 0 ? path.map((folder) => folder.title).join(" / ") : undefined;
};

/** `name` when the list holds that folder; undefined while the list is unknown or for a folder of another place. */
export const folderInList = (folders: readonly Folder[] | undefined, name: string | undefined): string | undefined =>
  name && folders?.some((folder) => folder.name === name) ? name : undefined;

/** Whether `name` is `ancestorName` or sits anywhere beneath it. */
export const isDescendantOrSelf = (folders: readonly Folder[], ancestorName: string, name: string): boolean =>
  folderPath(folders, name).some((folder) => folder.name === ancestorName);
