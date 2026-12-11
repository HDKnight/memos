import { Code } from "@connectrpc/connect";
import { Button, Tooltip } from "@usememos/ui";
import { PlusIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { FolderPickerDialog } from "@/components/FolderPicker";
import { useMemoFilterContext } from "@/contexts/MemoFilterContext";
import { useSpaceContext } from "@/contexts/SpaceContext";
import { useDelayedFlag, useLocalStorage } from "@/hooks";
import { useCreateFolder, useDeleteFolder, useFolders, useUpdateFolder } from "@/hooks/useFolderQueries";
import { hasConnectCode } from "@/lib/error";
import { buildFolderTree, folderPath, isDescendantOrSelf } from "@/lib/folder-tree";
import type { Folder } from "@/types/proto/api/folder_service_pb";
import { useTranslate } from "@/utils/i18n";
import { FolderTitleDialog, reportFolderError } from "./FolderDialogs";
import FolderTreeRow from "./FolderTreeRow";
import SidebarSection from "./SidebarSection";

const NO_FOLDERS: Folder[] = [];
const NO_EXPANDED: string[] = [];

type TitleDialogState = { kind: "create"; parent?: Folder } | { kind: "rename"; folder: Folder };

interface Props {
  onSelect?: () => void;
}

/** The current scope's folder tree: a Space's folders inside a Space, the viewer's personal folders elsewhere. */
const FoldersSection = ({ onSelect }: Props) => {
  const t = useTranslate();
  const { selectedSpaceName } = useSpaceContext();
  const { getFiltersByFactor, addFilter, removeFiltersByFactor } = useMemoFilterContext();
  const { data, error, isPending, isSuccess, refetch, isRefetching } = useFolders(selectedSpaceName);
  const folders = data ?? NO_FOLDERS;
  const createFolder = useCreateFolder();
  const updateFolder = useUpdateFolder();
  const deleteFolder = useDeleteFolder();
  const showLoading = useDelayedFlag(isPending, 300);
  // Folder names are unique across scopes, so one list holds every scope's open branches.
  const [storedExpanded, setExpanded] = useLocalStorage<string[]>("folder-tree-expanded", NO_EXPANDED);
  const expandedNames = Array.isArray(storedExpanded) ? storedExpanded : NO_EXPANDED;
  const expanded = useMemo(() => new Set(expandedNames), [expandedNames]);
  // Each dialog keeps its last subject after closing, so its copy does not change during the close animation.
  const [titleDialog, setTitleDialog] = useState<TitleDialogState>({ kind: "create" });
  const [moveTarget, setMoveTarget] = useState<Folder>();
  const [deleteTarget, setDeleteTarget] = useState<Folder>();
  const [openDialog, setOpenDialog] = useState<"title" | "move" | "delete">();
  const closeDialog = (open: boolean) => !open && setOpenDialog(undefined);
  const openTitleDialog = (state: TitleDialogState) => {
    setTitleDialog(state);
    setOpenDialog("title");
  };
  const openMoveDialog = (folder: Folder) => {
    setMoveTarget(folder);
    setOpenDialog("move");
  };
  const openDeleteDialog = (folder: Folder) => {
    setDeleteTarget(folder);
    setOpenDialog("delete");
  };

  const tree = useMemo(() => buildFolderTree(folders), [folders]);
  const activeName = getFiltersByFactor("folder")[0]?.value;
  const activeAncestors = useMemo(
    () =>
      new Set(
        activeName
          ? folderPath(folders, activeName)
              .slice(0, -1)
              .map((folder) => folder.name)
          : [],
      ),
    [folders, activeName],
  );

  // Reveal a folder selected from elsewhere (URL, breadcrumb) once; collapsing afterwards sticks.
  const revealedFor = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!activeName || activeAncestors.size === 0 || revealedFor.current === activeName) return;
    revealedFor.current = activeName;
    setExpanded((current) => {
      const names = Array.isArray(current) ? current : [];
      const missing = [...activeAncestors].filter((name) => !names.includes(name));
      return missing.length > 0 ? [...names, ...missing] : names;
    });
  }, [activeName, activeAncestors, setExpanded]);

  // A folder that left this scope (deleted or moved away by another member) cannot stay the filter.
  const activeMissing = isSuccess && !!activeName && !folders.some((folder) => folder.name === activeName);
  useEffect(() => {
    if (activeMissing) removeFiltersByFactor("folder");
  }, [activeMissing, removeFiltersByFactor]);

  // A server without folder support answers Unimplemented; there is nothing to offer there.
  if (hasConnectCode(error, Code.Unimplemented)) {
    return null;
  }

  const expand = (name: string) => setExpanded((current) => (current.includes(name) ? current : [...current, name]));

  const handleToggle = (name: string) =>
    setExpanded((current) => (current.includes(name) ? current.filter((item) => item !== name) : [...current, name]));

  const handleSelect = (folder: Folder) => {
    removeFiltersByFactor("folder");
    if (activeName !== folder.name) {
      addFilter({ factor: "folder", value: folder.name });
    }
    onSelect?.();
  };

  const handleTitleSubmit = async (title: string) => {
    if (titleDialog.kind === "create") {
      const parent = titleDialog.parent;
      await createFolder.mutateAsync({ space: selectedSpaceName, parent: parent?.name, title });
      if (parent) expand(parent.name);
    } else {
      await updateFolder.mutateAsync({ folder: { ...titleDialog.folder, title }, updateMask: ["title"] });
    }
  };

  const handleMove = async (parent: string | undefined) => {
    if (!moveTarget) return;
    try {
      await updateFolder.mutateAsync({ folder: { ...moveTarget, parent: parent ?? "" }, updateMask: ["parent"] });
      if (parent) expand(parent);
      setOpenDialog(undefined);
    } catch (error) {
      reportFolderError(error, t, t("folder.move"));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteFolder.mutateAsync({ name: deleteTarget.name, space: selectedSpaceName });
      if (activeName && isDescendantOrSelf(folders, deleteTarget.name, activeName)) {
        removeFiltersByFactor("folder");
      }
    } catch (error) {
      reportFolderError(error, t, t("folder.delete"));
    }
  };

  return (
    <SidebarSection
      label={t("folder.folders")}
      action={
        <Tooltip.Root>
          <Tooltip.Trigger
            render={
              <Button
                variant="ghost"
                size="xs"
                onClick={() => openTitleDialog({ kind: "create" })}
                aria-label={t("folder.create")}
                icon={<PlusIcon />}
              />
            }
          />
          <Tooltip.Popup>{t("folder.create")}</Tooltip.Popup>
        </Tooltip.Root>
      }
    >
      {data === undefined && error ? (
        <div className="flex h-7 min-w-0 items-center justify-between gap-2 ps-2 pe-1">
          <p className="min-w-0 truncate mu-caption text-mu-text-secondary">{t("folder.load-error")}</p>
          <Button variant="ghost" size="xs" loading={isRefetching} loadingLabel={t("common.retry")} onClick={() => void refetch()}>
            {t("common.retry")}
          </Button>
        </div>
      ) : isPending ? (
        showLoading && <p className="flex h-7 items-center ps-2 mu-caption text-mu-text-secondary">{t("folder.loading")}</p>
      ) : tree.length === 0 ? (
        <p className="flex h-7 items-center ps-2 mu-caption text-mu-text-secondary">{t("folder.empty")}</p>
      ) : (
        <div className="relative flex w-full flex-col items-stretch gap-0.5" role="tree" aria-label={t("folder.folders")}>
          {tree.map((node) => (
            <FolderTreeRow
              key={node.folder.name}
              node={node}
              activeName={activeName}
              activeAncestors={activeAncestors}
              expanded={expanded}
              onSelect={handleSelect}
              onToggle={handleToggle}
              onCreateChild={(parent) => openTitleDialog({ kind: "create", parent })}
              onRename={(folder) => openTitleDialog({ kind: "rename", folder })}
              onMove={openMoveDialog}
              onDelete={openDeleteDialog}
            />
          ))}
        </div>
      )}
      <FolderTitleDialog
        open={openDialog === "title"}
        onOpenChange={closeDialog}
        heading={titleDialog.kind === "rename" ? t("folder.rename") : titleDialog.parent ? t("folder.create-child") : t("folder.create")}
        submitLabel={titleDialog.kind === "rename" ? t("common.save") : t("common.create")}
        initialTitle={titleDialog.kind === "rename" ? titleDialog.folder.title : ""}
        onSubmit={handleTitleSubmit}
      />
      <FolderPickerDialog
        open={openDialog === "move"}
        onOpenChange={closeDialog}
        purpose="move-folder"
        folders={folders}
        value={moveTarget?.parent || undefined}
        isDisabled={(folder) => !!moveTarget && isDescendantOrSelf(folders, moveTarget.name, folder.name)}
        onConfirm={handleMove}
      />
      <ConfirmDialog
        open={openDialog === "delete"}
        onOpenChange={closeDialog}
        title={t("folder.delete-confirm", { title: deleteTarget?.title ?? "" })}
        confirmLabel={t("folder.delete")}
        cancelLabel={t("common.cancel")}
        onConfirm={handleDelete}
        confirmVariant="danger"
      />
    </SidebarSection>
  );
};

export default FoldersSection;
