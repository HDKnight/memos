import { create } from "@bufbuild/protobuf";
import { describe, expect, it } from "vitest";
import { canDropMemo, dropZoneAt, planFolderDrop } from "@/lib/folder-drop";
import { type Folder, FolderSchema } from "@/types/proto/api/folder_service_pb";
import { type User, User_Role, UserSchema } from "@/types/proto/api/user_service_pb";

const folder = (name: string, sortOrder = 0, parent?: string, space?: string): Folder =>
  create(FolderSchema, {
    name: `folders/${name}`,
    title: name.toUpperCase(),
    parent: parent ? `folders/${parent}` : undefined,
    sortOrder,
    space,
  });

const user = (name: string, role = User_Role.USER): User => create(UserSchema, { name: `users/${name}`, role });

describe("dropZoneAt", () => {
  it("splits a row into a top quarter, a middle half and a bottom quarter", () => {
    expect(dropZoneAt(0, 28)).toBe("before");
    expect(dropZoneAt(6, 28)).toBe("before");
    expect(dropZoneAt(7, 28)).toBe("inside");
    expect(dropZoneAt(14, 28)).toBe("inside");
    expect(dropZoneAt(21, 28)).toBe("after");
    expect(dropZoneAt(28, 28)).toBe("after");
  });

  it("treats a row without height as its middle", () => {
    expect(dropZoneAt(0, 0)).toBe("inside");
  });
});

describe("planFolderDrop", () => {
  // a(0) [a1(0), a2(1)], b(1), c(5)
  const folders = [folder("a", 0), folder("a1", 0, "a"), folder("a2", 1, "a"), folder("b", 1), folder("c", 5)];

  it("rejects dropping a folder onto itself in any zone", () => {
    for (const zone of ["before", "inside", "after"] as const) {
      expect(planFolderDrop(folders, "folders/a", { folder: "folders/a", zone })).toBeNull();
    }
  });

  it("rejects dropping a folder onto or beside its descendants", () => {
    expect(planFolderDrop(folders, "folders/a", { folder: "folders/a1", zone: "inside" })).toBeNull();
    expect(planFolderDrop(folders, "folders/a", { folder: "folders/a2", zone: "after" })).toBeNull();
  });

  it("rejects a folder of another place", () => {
    const mixed = [folder("s", 0, undefined, "spaces/one"), folder("p", 0)];
    expect(planFolderDrop(mixed, "folders/s", { folder: "folders/p", zone: "inside" })).toBeNull();
    expect(planFolderDrop(mixed, "folders/p", { folder: "folders/s", zone: "before" })).toBeNull();
  });

  it("rejects unknown folders", () => {
    expect(planFolderDrop(folders, "folders/missing", { folder: "folders/a", zone: "inside" })).toBeNull();
    expect(planFolderDrop(folders, "folders/b", { folder: "folders/missing", zone: "inside" })).toBeNull();
  });

  it("moves into a row's middle as its last child", () => {
    expect(planFolderDrop(folders, "folders/b", { folder: "folders/a", zone: "inside" })).toEqual({
      parent: "folders/a",
      sortOrder: 2,
      updates: [],
    });
  });

  it("moves into a folder without children at order 0", () => {
    expect(planFolderDrop(folders, "folders/a1", { folder: "folders/c", zone: "inside" })).toEqual({
      parent: "folders/c",
      sortOrder: 0,
      updates: [],
    });
  });

  it("places a sibling between two neighbors with room", () => {
    expect(planFolderDrop(folders, "folders/a1", { folder: "folders/c", zone: "before" })).toEqual({
      parent: undefined,
      sortOrder: 3,
      updates: [],
    });
  });

  it("places a sibling after the last one", () => {
    expect(planFolderDrop(folders, "folders/a1", { folder: "folders/c", zone: "after" })).toEqual({
      parent: undefined,
      sortOrder: 6,
      updates: [],
    });
  });

  it("places a sibling before the first one when the order can go lower", () => {
    const list = [folder("x", 3), folder("y", 4), folder("z", 0, "y")];
    expect(planFolderDrop(list, "folders/z", { folder: "folders/x", zone: "before" })).toEqual({
      parent: undefined,
      sortOrder: 2,
      updates: [],
    });
  });

  it("renumbers the layer when neighbors leave no room", () => {
    // a(0) and b(1) are adjacent: dropping a2 between them renumbers the top level.
    expect(planFolderDrop(folders, "folders/a2", { folder: "folders/b", zone: "before" })).toEqual({
      parent: undefined,
      sortOrder: 1,
      updates: [
        { name: "folders/b", sortOrder: 2 },
        { name: "folders/c", sortOrder: 3 },
      ],
    });
  });

  it("renumbers when neighbors share an order", () => {
    const list = [folder("x", 0), folder("y", 0), folder("z", 0, "x")];
    // Tree order: X, Y (same order, by title). Dropping Z after X lands between them.
    expect(planFolderDrop(list, "folders/z", { folder: "folders/x", zone: "after" })).toEqual({
      parent: undefined,
      sortOrder: 1,
      updates: [{ name: "folders/y", sortOrder: 2 }],
    });
  });

  it("renumbers when the first sibling is already at order 0", () => {
    expect(planFolderDrop(folders, "folders/a2", { folder: "folders/a", zone: "before" })).toEqual({
      parent: undefined,
      sortOrder: 0,
      updates: [
        { name: "folders/a", sortOrder: 1 },
        { name: "folders/b", sortOrder: 2 },
        { name: "folders/c", sortOrder: 3 },
      ],
    });
  });

  it("reorders within the same parent", () => {
    expect(planFolderDrop(folders, "folders/a1", { folder: "folders/a2", zone: "after" })).toEqual({
      parent: "folders/a",
      sortOrder: 2,
      updates: [],
    });
  });

  it("returns null for a drop that keeps the folder where it is", () => {
    expect(planFolderDrop(folders, "folders/a2", { folder: "folders/a1", zone: "after" })).toBeNull();
    expect(planFolderDrop(folders, "folders/b", { folder: "folders/c", zone: "before" })).toBeNull();
    expect(planFolderDrop(folders, "folders/a2", { folder: "folders/a", zone: "inside" })).toBeNull();
  });

  it("moves to the end of the top level when dropped on the root zone", () => {
    expect(planFolderDrop(folders, "folders/a1", "root")).toEqual({ parent: undefined, sortOrder: 6, updates: [] });
  });

  it("returns null on the root zone for the last top-level folder", () => {
    expect(planFolderDrop(folders, "folders/c", "root")).toBeNull();
  });

  it("moves a folder whose parent is not in the list to the top level", () => {
    const list = [folder("x", 0), folder("orphan", 0, "gone")];
    expect(planFolderDrop(list, "folders/orphan", "root")).toEqual({ parent: undefined, sortOrder: 1, updates: [] });
  });
});

describe("canDropMemo", () => {
  const personal = folder("p");
  const spaceFolder = folder("s", 0, undefined, "spaces/one");
  const author = user("alice");
  const admin = user("root", User_Role.ADMIN);

  it("files the author's personal memo into a personal folder", () => {
    expect(canDropMemo({ creator: "users/alice" }, personal, author)).toBe(true);
  });

  it("files a Space memo into a folder of the same Space", () => {
    expect(canDropMemo({ creator: "users/alice", space: "spaces/one" }, spaceFolder, author)).toBe(true);
  });

  it("rejects a folder of a different place than the memo", () => {
    expect(canDropMemo({ creator: "users/alice" }, spaceFolder, author)).toBe(false);
    expect(canDropMemo({ creator: "users/alice", space: "spaces/one" }, personal, author)).toBe(false);
    expect(canDropMemo({ creator: "users/alice", space: "spaces/two" }, spaceFolder, author)).toBe(false);
  });

  it("follows canFileMemoIn for who may file", () => {
    expect(canDropMemo({ creator: "users/bob", space: "spaces/one" }, spaceFolder, author)).toBe(false);
    expect(canDropMemo({ creator: "users/bob", space: "spaces/one" }, spaceFolder, admin)).toBe(true);
    expect(canDropMemo({ creator: "users/bob" }, personal, admin)).toBe(false);
    expect(canDropMemo({ creator: "users/alice" }, personal, undefined)).toBe(false);
  });

  it("rejects the folder the memo is already in", () => {
    expect(canDropMemo({ creator: "users/alice", folder: "folders/p" }, personal, author)).toBe(false);
  });
});
