import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";
import { buildFolderTree, folderInList, folderPath, folderPathLabel, isDescendantOrSelf } from "@/lib/folder-tree";
import { type Folder, FolderSchema } from "@/types/proto/api/folder_service_pb";

const folder = (name: string, title: string, parent?: string, sortOrder = 0): Folder =>
  create(FolderSchema, { name: `folders/${name}`, title, parent: parent ? `folders/${parent}` : undefined, sortOrder });

const names = (nodes: ReturnType<typeof buildFolderTree>): unknown =>
  nodes.map((node) => (node.children.length > 0 ? [node.folder.name, names(node.children)] : node.folder.name));

describe("buildFolderTree", () => {
  it("nests children under their parents with depth", () => {
    const tree = buildFolderTree([folder("c", "C", "a"), folder("a", "A"), folder("b", "B", "a"), folder("d", "D", "b")]);

    expect(names(tree)).toEqual([["folders/a", [["folders/b", ["folders/d"]], "folders/c"]]]);
    expect(tree[0].depth).toBe(0);
    expect(tree[0].children[0].depth).toBe(1);
    expect(tree[0].children[0].children[0].depth).toBe(2);
  });

  it("orders siblings by sort order, then title, then name", () => {
    const tree = buildFolderTree([
      folder("z", "Same", undefined, 0),
      folder("y", "Same", undefined, 0),
      folder("x", "Alpha", undefined, 1),
      folder("w", "Beta", undefined, 0),
    ]);

    expect(names(tree)).toEqual(["folders/w", "folders/y", "folders/z", "folders/x"]);
  });

  it("lifts orphans whose parent is missing to the top level", () => {
    const tree = buildFolderTree([folder("a", "A"), folder("orphan", "Orphan", "gone")]);

    expect(names(tree)).toEqual(["folders/a", "folders/orphan"]);
    expect(tree[1].depth).toBe(0);
  });

  it("does not loop on a parent cycle", () => {
    const tree = buildFolderTree([folder("a", "A", "b"), folder("b", "B", "a")]);

    expect(tree.length).toBeGreaterThan(0);
  });

  it("returns an empty tree for no folders", () => {
    expect(buildFolderTree([])).toEqual([]);
  });
});

describe("folderPath", () => {
  const folders = [folder("a", "A"), folder("b", "B", "a"), folder("c", "C", "b")];

  it("lists ancestors from the root down to the folder itself", () => {
    expect(folderPath(folders, "folders/c").map((item) => item.title)).toEqual(["A", "B", "C"]);
  });

  it("returns an empty path for an unknown folder", () => {
    expect(folderPath(folders, "folders/missing")).toEqual([]);
  });

  it("stops at a parent cycle", () => {
    const cyclic = [folder("a", "A", "b"), folder("b", "B", "a")];
    expect(folderPath(cyclic, "folders/a").map((item) => item.title)).toEqual(["B", "A"]);
  });
});

describe("isDescendantOrSelf", () => {
  const folders = [folder("a", "A"), folder("b", "B", "a"), folder("c", "C", "b"), folder("d", "D")];

  it("is true for the folder itself and every descendant", () => {
    expect(isDescendantOrSelf(folders, "folders/a", "folders/a")).toBe(true);
    expect(isDescendantOrSelf(folders, "folders/a", "folders/b")).toBe(true);
    expect(isDescendantOrSelf(folders, "folders/a", "folders/c")).toBe(true);
  });

  it("is false for ancestors and unrelated folders", () => {
    expect(isDescendantOrSelf(folders, "folders/c", "folders/a")).toBe(false);
    expect(isDescendantOrSelf(folders, "folders/a", "folders/d")).toBe(false);
  });
});

describe("folderPathLabel", () => {
  it("reads the path from the top-level ancestor down, and nothing for an unknown folder", () => {
    const folders = [folder("a", "Work"), folder("b", "Plans", "a")];
    expect(folderPathLabel(folders, "folders/b")).toBe("Work / Plans");
    expect(folderPathLabel(folders, "folders/x")).toBeUndefined();
  });
});

describe("folderInList", () => {
  it("keeps a folder only while the list holds it", () => {
    const folders = [folder("a", "Work")];
    expect(folderInList(folders, "folders/a")).toBe("folders/a");
    expect(folderInList(folders, "folders/x")).toBeUndefined();
    expect(folderInList(undefined, "folders/a")).toBeUndefined();
  });
});
