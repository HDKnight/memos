import { create } from "@bufbuild/protobuf";
import { FieldMaskSchema } from "@bufbuild/protobuf/wkt";
import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { folderServiceClient } from "@/connect";
import { memoKeys } from "@/hooks/useMemoQueries";
import { type Folder, FolderSchema } from "@/types/proto/api/folder_service_pb";

const PERSONAL_SCOPE = "personal";

export const folderKeys = {
  all: ["folders"] as const,
  list: (scope: string) => [...folderKeys.all, "list", scope] as const,
};

/** A Space's folders are cached under its name; folders outside any Space belong to the caller. */
const folderScope = (space?: string): string => space || PERSONAL_SCOPE;

export type CreateFolderVariables = { space?: string; parent?: string; title: string };
export type UpdateFolderVariables = { folder: Folder; updateMask: string[] };
export type DeleteFolderVariables = { name: string; space?: string };

const invalidateFolderList = (queryClient: QueryClient, space?: string) =>
  queryClient.invalidateQueries({ queryKey: folderKeys.list(folderScope(space)) });

export function useFolders(space?: string, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: folderKeys.list(folderScope(space)),
    queryFn: async () => (await folderServiceClient.listFolders({ space: space ?? "" })).folders,
    enabled: options?.enabled ?? true,
  });
}

export function useCreateFolder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ space, parent, title }: CreateFolderVariables) =>
      folderServiceClient.createFolder({ folder: create(FolderSchema, { space, parent, title }) }),
    onSuccess: (_folder, { space }) => {
      void invalidateFolderList(queryClient, space);
    },
  });
}

export function useUpdateFolder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ folder, updateMask }: UpdateFolderVariables) =>
      folderServiceClient.updateFolder({
        folder,
        updateMask: create(FieldMaskSchema, { paths: updateMask }),
      }),
    onSuccess: (_folder, { folder, updateMask }) => {
      void invalidateFolderList(queryClient, folder.space);
      // A move changes which folder views a memo shows up in.
      if (updateMask.includes("parent")) {
        void queryClient.invalidateQueries({ queryKey: memoKeys.all });
      }
    },
  });
}

export function useDeleteFolder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ name }: DeleteFolderVariables): Promise<void> => {
      await folderServiceClient.deleteFolder({ name });
    },
    onSuccess: (_result, { space }) => {
      void invalidateFolderList(queryClient, space);
      void queryClient.invalidateQueries({ queryKey: memoKeys.all });
    },
  });
}
