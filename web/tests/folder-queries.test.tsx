import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { folderKeys, useCreateFolder, useDeleteFolder, useFolders, useUpdateFolder } from "@/hooks/useFolderQueries";
import { memoKeys } from "@/hooks/useMemoQueries";
import { FolderSchema } from "@/types/proto/api/folder_service_pb";

const clients = vi.hoisted(() => ({
  listFolders: vi.fn(),
  createFolder: vi.fn(),
  updateFolder: vi.fn(),
  deleteFolder: vi.fn(),
}));

const VIEWER = "users/test";
const OTHER_VIEWER = "users/other";
const viewer = vi.hoisted(() => ({ current: undefined as { name: string } | undefined }));

vi.mock("@/connect", () => ({
  folderServiceClient: clients,
}));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => viewer.current }));

const SPACE = "spaces/product";

const createQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

const createWrapper = (queryClient: QueryClient) =>
  function QueryWrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };

describe("Folder queries", () => {
  beforeEach(() => {
    viewer.current = { name: VIEWER };
    for (const client of Object.values(clients)) {
      client.mockReset();
    }
  });

  it("keys personal and Space folders apart", () => {
    expect(folderKeys.all).toEqual(["folders"]);
    expect(folderKeys.list(VIEWER, "personal")).toEqual(["folders", "list", VIEWER, "personal"]);
    expect(folderKeys.list(VIEWER, SPACE)).not.toEqual(folderKeys.list(VIEWER, "personal"));
    expect(folderKeys.list(VIEWER, "personal")).not.toEqual(folderKeys.list(OTHER_VIEWER, "personal"));
  });

  it("waits for a signed-in viewer before listing", async () => {
    viewer.current = undefined;
    const queryClient = createQueryClient();
    const { result } = renderHook(() => useFolders(), { wrapper: createWrapper(queryClient) });

    await waitFor(() => expect(result.current.fetchStatus).toBe("idle"));
    expect(clients.listFolders).not.toHaveBeenCalled();
  });

  it("lists a Space's folders, or the caller's personal folders without a Space", async () => {
    clients.listFolders.mockImplementation(async ({ space }: { space: string }) => ({
      folders: [create(FolderSchema, { name: space ? "folders/space" : "folders/mine", title: "F" })],
    }));
    const queryClient = createQueryClient();

    const personal = renderHook(() => useFolders(), { wrapper: createWrapper(queryClient) });
    await waitFor(() => expect(personal.result.current.data?.map((folder) => folder.name)).toEqual(["folders/mine"]));
    expect(clients.listFolders).toHaveBeenLastCalledWith({ space: "" });

    const space = renderHook(() => useFolders(SPACE), { wrapper: createWrapper(queryClient) });
    await waitFor(() => expect(space.result.current.data?.map((folder) => folder.name)).toEqual(["folders/space"]));
    expect(clients.listFolders).toHaveBeenLastCalledWith({ space: SPACE });
    expect(queryClient.getQueryData(folderKeys.list(VIEWER, "personal"))).toHaveLength(1);
    expect(queryClient.getQueryData(folderKeys.list(VIEWER, SPACE))).toHaveLength(1);
  });

  it("creates a folder and refreshes its scope's list", async () => {
    const created = create(FolderSchema, { name: "folders/new", space: SPACE, parent: "folders/top", title: "New" });
    clients.createFolder.mockResolvedValue(created);
    const queryClient = createQueryClient();
    queryClient.setQueryData(folderKeys.list(VIEWER, SPACE), []);
    queryClient.setQueryData(folderKeys.list(VIEWER, "personal"), []);
    const { result } = renderHook(() => useCreateFolder(), { wrapper: createWrapper(queryClient) });

    await act(async () => {
      await result.current.mutateAsync({ space: SPACE, parent: "folders/top", title: "New" });
    });

    expect(clients.createFolder).toHaveBeenCalledWith({
      folder: expect.objectContaining({ space: SPACE, parent: "folders/top", title: "New" }),
    });
    expect(queryClient.getQueryState(folderKeys.list(VIEWER, SPACE))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(folderKeys.list(VIEWER, "personal"))?.isInvalidated).toBe(false);
  });

  it("refreshes memos only when an update moves a folder", async () => {
    const folder = create(FolderSchema, { name: "folders/a", title: "A" });
    clients.updateFolder.mockResolvedValue(folder);
    const queryClient = createQueryClient();
    queryClient.setQueryData(folderKeys.list(VIEWER, "personal"), [folder]);
    queryClient.setQueryData(memoKeys.lists(), []);
    const { result } = renderHook(() => useUpdateFolder(), { wrapper: createWrapper(queryClient) });

    await act(async () => {
      await result.current.mutateAsync({ folder, updateMask: ["title"] });
    });
    expect(clients.updateFolder).toHaveBeenCalledWith({
      folder: expect.objectContaining({ name: "folders/a", title: "A" }),
      updateMask: expect.objectContaining({ paths: ["title"] }),
    });
    expect(queryClient.getQueryState(folderKeys.list(VIEWER, "personal"))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(memoKeys.lists())?.isInvalidated).toBe(false);

    await act(async () => {
      await result.current.mutateAsync({ folder, updateMask: ["parent"] });
    });
    expect(queryClient.getQueryState(memoKeys.lists())?.isInvalidated).toBe(true);
  });

  it("deletes a folder and refreshes its list and memos", async () => {
    clients.deleteFolder.mockResolvedValue({});
    const queryClient = createQueryClient();
    queryClient.setQueryData(folderKeys.list(VIEWER, SPACE), []);
    queryClient.setQueryData(memoKeys.lists(), []);
    const { result } = renderHook(() => useDeleteFolder(), { wrapper: createWrapper(queryClient) });

    await act(async () => {
      await result.current.mutateAsync({ name: "folders/a", space: SPACE });
    });

    expect(clients.deleteFolder).toHaveBeenCalledWith({ name: "folders/a" });
    expect(queryClient.getQueryState(folderKeys.list(VIEWER, SPACE))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(memoKeys.lists())?.isInvalidated).toBe(true);
  });
});
