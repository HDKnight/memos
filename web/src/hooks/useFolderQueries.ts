import { create } from "@bufbuild/protobuf";
import { FieldMaskSchema } from "@bufbuild/protobuf/wkt";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback } from "react";
import { folderServiceClient } from "@/connect";
import useCurrentUser from "@/hooks/useCurrentUser";
import { memoKeys } from "@/hooks/useMemoQueries";
import { type Folder, FolderSchema } from "@/types/proto/api/folder_service_pb";

const PERSONAL_SCOPE = "personal";

export const folderKeys = {
  all: ["folders"] as const,
  lists: () => [...folderKeys.all, "list"] as const,
  /** Viewer-isolated like spaceKeys: "personal" means a different set of folders for every viewer. */
  list: (viewerName: string, scope: string) => [...folderKeys.lists(), viewerName, scope] as const,
};

/** A Space's folders are cached under its name; folders outside any Space belong to the caller. */
export const folderScope = (space?: string): string => space || PERSONAL_SCOPE;

export type CreateFolderVariables = { space?: string; parent?: string; title: string };
export type UpdateFolderVariables = { folder: Folder; updateMask: string[] };
export type DeleteFolderVariables = { name: string; space?: string };

const invalidateFolderList = (queryClient: QueryClient, viewerName: string, space?: string) =>
  queryClient.invalidateQueries({ queryKey: folderKeys.list(viewerName, folderScope(space)) });

export function useFolders(space?: string, options?: { enabled?: boolean }) {
  const viewerName = useCurrentUser()?.name ?? "";
  return useQuery({
    queryKey: folderKeys.list(viewerName, folderScope(space)),
    queryFn: async () => (await folderServiceClient.listFolders({ space: space ?? "" })).folders,
    enabled: Boolean(viewerName) && (options?.enabled ?? true),
  });
}

/** Reads a place's folders from the cache without fetching, for an event handler; undefined until a list has loaded them. */
export function useCachedFolders(): (space?: string) => Folder[] | undefined {
  const queryClient = useQueryClient();
  const viewerName = useCurrentUser()?.name ?? "";
  return useCallback(
    (space?: string) => (viewerName ? queryClient.getQueryData<Folder[]>(folderKeys.list(viewerName, folderScope(space))) : undefined),
    [queryClient, viewerName],
  );
}

export function useCreateFolder() {
  const queryClient = useQueryClient();
  const viewerName = useCurrentUser()?.name ?? "";

  return useMutation({
    mutationFn: ({ space, parent, title }: CreateFolderVariables) =>
      folderServiceClient.createFolder({ folder: create(FolderSchema, { space, parent, title }) }),
    onSuccess: (_folder, { space }) => {
      void invalidateFolderList(queryClient, viewerName, space);
    },
  });
}

export function useUpdateFolder() {
  const queryClient = useQueryClient();
  const viewerName = useCurrentUser()?.name ?? "";

  return useMutation({
    mutationFn: ({ folder, updateMask }: UpdateFolderVariables) =>
      folderServiceClient.updateFolder({
        folder,
        updateMask: create(FieldMaskSchema, { paths: updateMask }),
      }),
    onSuccess: (_folder, { folder, updateMask }) => {
      void invalidateFolderList(queryClient, viewerName, folder.space);
      // A move changes which folder views a memo shows up in.
      if (updateMask.includes("parent")) {
        void queryClient.invalidateQueries({ queryKey: memoKeys.all });
      }
    },
  });
}

export function useDeleteFolder() {
  const queryClient = useQueryClient();
  const viewerName = useCurrentUser()?.name ?? "";

  return useMutation({
    mutationFn: async ({ name }: DeleteFolderVariables): Promise<void> => {
      await folderServiceClient.deleteFolder({ name });
    },
    onSuccess: (_result, { space }) => {
      void invalidateFolderList(queryClient, viewerName, space);
      void queryClient.invalidateQueries({ queryKey: memoKeys.all });
    },
  });
}
