import { create } from "@bufbuild/protobuf";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defaultFolderFor, followListFolder, initialEditorState } from "@/components/MemoEditor/edit/initialState";
import { cacheService } from "@/components/MemoEditor/edit/services/cacheService";
import { memoService } from "@/components/MemoEditor/edit/services/memoService";
import { createInitialState, type EditorState, editorActions, editorReducer } from "@/components/MemoEditor/edit/state";
import { type Memo, MemoSchema, Visibility } from "@/types/proto/api/memo_service_pb";
import { clientSaveOperations as ops } from "./helpers/memo-save-operations";

const clients = vi.hoisted(() => ({
  getMemo: vi.fn(),
  updateMemo: vi.fn(),
  createMemo: vi.fn(),
}));

vi.mock("@/connect", () => ({
  attachmentServiceClient: { createAttachment: vi.fn() },
  memoServiceClient: clients,
}));

const stored = (fields: Partial<Memo> = {}) =>
  create(MemoSchema, { name: "memos/1", content: "Same", visibility: Visibility.PRIVATE, ...fields } as Parameters<typeof create>[1]);

const editedFrom = (memo: Memo, metadata: Partial<EditorState["metadata"]>): EditorState => {
  const state = createInitialState();
  const initial = memoService.fromMemo(memo);
  return { ...state, ...initial, metadata: { ...state.metadata, ...initial.metadata, ...metadata } };
};

const withMetadata = (metadata: Partial<EditorState["metadata"]>): EditorState => {
  const state = createInitialState();
  return { ...state, content: "Hello", metadata: { ...state.metadata, ...metadata } };
};

const savedMask = () => clients.updateMemo.mock.calls[0][0].updateMask.paths as string[];
const savedMemo = () => clients.updateMemo.mock.calls[0][0].memo as Memo;
const createdMemo = () => clients.createMemo.mock.calls[0][0].memo as Memo;

describe("the editor's folder", () => {
  beforeEach(() => {
    localStorage.clear();
    for (const client of Object.values(clients)) client.mockReset();
    clients.updateMemo.mockImplementation(async ({ memo }: { memo: Memo }) => memo);
    clients.createMemo.mockImplementation(async ({ memo }: { memo: Memo }) => ({ ...memo, name: "memos/new" }));
  });

  describe("state", () => {
    it("drops the folder when the Space changes, as the server does", () => {
      const state = withMetadata({ folder: "folders/a" });
      expect(editorReducer(state, editorActions.setMetadata({ space: "spaces/work" })).metadata.folder).toBeUndefined();

      const placed = withMetadata({ space: "spaces/work", folder: "folders/a" });
      expect(editorReducer(placed, editorActions.setMetadata({ space: undefined })).metadata.folder).toBeUndefined();
    });

    it("keeps the folder when the Space stays, or when the change names a new folder", () => {
      const placed = withMetadata({ space: "spaces/work", folder: "folders/a" });
      expect(editorReducer(placed, editorActions.setMetadata({ space: "spaces/work" })).metadata.folder).toBe("folders/a");
      expect(editorReducer(placed, editorActions.setMetadata({ visibility: Visibility.PUBLIC })).metadata.folder).toBe("folders/a");
      expect(editorReducer(placed, editorActions.setMetadata({ space: "spaces/home", folder: "folders/b" })).metadata.folder).toBe(
        "folders/b",
      );
    });
  });

  describe("saving", () => {
    it("loads the memo's folder", () => {
      expect(memoService.fromMemo(stored({ folder: "folders/a" })).metadata.folder).toBe("folders/a");
      expect(memoService.fromMemo(stored()).metadata.folder).toBeUndefined();
    });

    it("files an edited memo with the folder mask", async () => {
      const memo = stored({ folder: "folders/a" });
      clients.getMemo.mockResolvedValue(memo);

      await memoService.save(editedFrom(memo, { folder: "folders/b" }), { memoName: memo.name }, ops);

      expect(savedMask()).toEqual(["folder"]);
      expect(savedMemo().folder).toBe("folders/b");
    });

    it("clears the folder with an empty name", async () => {
      const memo = stored({ folder: "folders/a" });
      clients.getMemo.mockResolvedValue(memo);

      await memoService.save(editedFrom(memo, { folder: undefined }), { memoName: memo.name }, ops);

      expect(savedMask()).toEqual(["folder"]);
      expect(savedMemo().folder).toBe("");
    });

    it("leaves the folder out when it is unchanged", async () => {
      const memo = stored({ folder: "folders/a" });
      clients.getMemo.mockResolvedValue(memo);

      await memoService.save({ ...editedFrom(memo, {}), content: "Edited" }, { memoName: memo.name }, ops);

      expect(savedMask()).not.toContain("folder");
    });

    it("sends a new folder together with a Space move", async () => {
      const memo = stored({ space: "spaces/work", folder: "folders/a", visibility: Visibility.SPACE });
      clients.getMemo.mockResolvedValue(memo);

      await memoService.save(editedFrom(memo, { space: "spaces/home", folder: "folders/b" }), { memoName: memo.name }, ops);

      expect(new Set(savedMask())).toEqual(new Set(["space", "visibility", "folder"]));
      expect(savedMemo().folder).toBe("folders/b");
    });

    it("creates a memo in the chosen folder", async () => {
      await memoService.save(withMetadata({ folder: "folders/a" }), {}, ops);
      expect(createdMemo().folder).toBe("folders/a");
    });

    it("never files a comment", async () => {
      await memoService.save(withMetadata({ folder: "folders/a" }), { parentMemoName: "memos/parent" }, ops);
      expect(createdMemo().folder).toBeUndefined();
    });
  });

  describe("the default folder", () => {
    it("applies where the memo is written", () => {
      expect(defaultFolderFor({ defaultFolder: "folders/a" })).toBe("folders/a");
      expect(defaultFolderFor({ defaultFolder: "folders/a", defaultSpace: "spaces/work" })).toBe("folders/a");
    });

    it("does not follow a draft into another Space", () => {
      expect(defaultFolderFor({ defaultFolder: "folders/a", draftSpace: "spaces/work" })).toBeUndefined();
    });

    it("starts a new memo in the folder the list shows", () => {
      const state = initialEditorState({ draftKey: "k", defaultFolder: "folders/a", canChooseFolder: true });
      expect(state.metadata.folder).toBe("folders/a");
    });

    it("keeps a restored draft's own folder", () => {
      cacheService.saveNow("k", { content: "Draft", attachments: [], folder: "folders/b" });
      const state = initialEditorState({ draftKey: "k", defaultFolder: "folders/a", canChooseFolder: true });
      expect(state.metadata.folder).toBe("folders/b");
    });

    it("leaves a draft placed in another Space out of the list's folder", () => {
      cacheService.saveNow("k", { content: "Draft", attachments: [], space: "spaces/work" });
      const state = initialEditorState({ draftKey: "k", defaultFolder: "folders/a", canChooseFolder: true, canChooseSpace: true });
      expect(state.metadata.space).toBe("spaces/work");
      expect(state.metadata.folder).toBeUndefined();
    });

    it("gives a comment no folder", () => {
      cacheService.saveNow("k", { content: "Draft", attachments: [], folder: "folders/b" });
      expect(initialEditorState({ draftKey: "k", defaultFolder: "folders/a" }).metadata.folder).toBeUndefined();
    });
  });

  describe("following the list's folder", () => {
    it("fills in the list's folder once the place's list holds it", () => {
      expect(followListFolder({ previous: undefined, next: "folders/a" })).toEqual({ folder: "folders/a" });
    });

    it("replaces the folder the previous list put on the draft, and clears it on leaving the folder", () => {
      expect(followListFolder({ previous: "folders/a", next: "folders/b", current: "folders/a" })).toEqual({ folder: "folders/b" });
      expect(followListFolder({ previous: "folders/a", next: undefined, current: "folders/a" })).toEqual({ folder: undefined });
    });

    it("keeps a folder the user chose", () => {
      expect(followListFolder({ previous: "folders/a", next: "folders/b", current: "folders/c" })).toBeUndefined();
      expect(followListFolder({ previous: undefined, next: "folders/b", current: "folders/c" })).toBeUndefined();
    });

    it("does not file a draft placed in another Space", () => {
      expect(followListFolder({ previous: undefined, next: "folders/a", draftSpace: "spaces/work" })).toEqual({ folder: undefined });
    });
  });

  describe("drafts", () => {
    it("remembers the folder, and a removed one", () => {
      cacheService.saveNow("k", { content: "Draft", attachments: [], folder: "folders/a" });
      expect(cacheService.loadDraft("k").folder).toBe("folders/a");

      cacheService.saveNow("k", { content: "Draft", attachments: [], folder: null });
      expect(cacheService.loadDraft("k").folder).toBeNull();
    });

    it("restores an edit's folder change over the memo", () => {
      const memo = stored({ folder: "folders/a" });
      cacheService.saveNow("e", { content: "Edited", attachments: [], folder: null, baseUpdateTime: "" });
      expect(initialEditorState({ memo, draftKey: "e" }).metadata.folder).toBeUndefined();

      cacheService.saveNow("e", { content: "Edited", attachments: [], folder: "folders/b", baseUpdateTime: "" });
      expect(initialEditorState({ memo, draftKey: "e" }).metadata.folder).toBe("folders/b");
    });

    it("keeps the memo's folder under an edit draft written before folders", () => {
      const memo = stored({ folder: "folders/a" });
      cacheService.saveNow("e", { content: "Edited", attachments: [], baseUpdateTime: "" });
      expect(initialEditorState({ memo, draftKey: "e" }).metadata.folder).toBe("folders/a");
    });
  });
});
