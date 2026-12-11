import { Button, Tooltip } from "@usememos/ui";
import { PlusIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { FolderPickerDialog } from "@/components/FolderPicker";
import { useMemoFilterContext } from "@/contexts/MemoFilterContext";
import { useSpaceContext } from "@/contexts/SpaceContext";
import { useDelayedFlag, useLocalStorage } from "@/hooks";
import { useCreateFolder, useDeleteFolder, useFolders, useUpdateFolder } from "@/hooks/useFolderQueries";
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
  const { data: folders = NO_FOLDERS, isPending, isError } = useFolders(selectedSpaceName);
  const createFolder = useCreateFolder();
  const updateFolder = useUpdateFolder();
  const deleteFolder = useDeleteFolder();
  const showLoading = useDelayedFlag(isPending, 300);
  // Folder names are unique across scopes, so one list holds every scope's open branches.
  const [storedExpanded, setExpanded] = useLocalStorage<string[]>("folder-tree-expanded", NO_EXPANDED);
  const expandedNames = Array.isArray(storedExpanded) ? storedExpanded : NO_EXPANDED;
  const expanded = useMemo(() => new Set(expandedNames), [expandedNames]);
  const [titleDialog, setTitleDialog] = useState<TitleDialogState>();
  const [moveTarget, setMoveTarget] = useState<Folder>();
  const [deleteTarget, setDeleteTarget] = useState<Folder>();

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

  if (isError) {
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
    if (!titleDialog) return;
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
      setMoveTarget(undefined);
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
                onClick={() => setTitleDialog({ kind: "create" })}
                aria-label={t("folder.create")}
                icon={<PlusIcon />}
              />
            }
          />
          <Tooltip.Popup>{t("folder.create")}</Tooltip.Popup>
        </Tooltip.Root>
      }
    >
      {isPending ? (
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
              onCreateChild={(parent) => setTitleDialog({ kind: "create", parent })}
              onRename={(folder) => setTitleDialog({ kind: "rename", folder })}
              onMove={setMoveTarget}
              onDelete={setDeleteTarget}
            />
          ))}
        </div>
      )}
      <FolderTitleDialog
        open={!!titleDialog}
        onOpenChange={(open) => !open && setTitleDialog(undefined)}
        heading={titleDialog?.kind === "rename" ? t("folder.rename") : titleDialog?.parent ? t("folder.create-child") : t("folder.create")}
        submitLabel={titleDialog?.kind === "rename" ? t("common.save") : t("common.create")}
        initialTitle={titleDialog?.kind === "rename" ? titleDialog.folder.title : ""}
        onSubmit={handleTitleSubmit}
      />
      <FolderPickerDialog
        open={!!moveTarget}
        onOpenChange={(open) => !open && setMoveTarget(undefined)}
        purpose="move-folder"
        folders={folders}
        value={moveTarget?.parent || undefined}
        isDisabled={(folder) => !!moveTarget && isDescendantOrSelf(folders, moveTarget.name, folder.name)}
        onConfirm={handleMove}
      />
      <ConfirmDialog
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(undefined)}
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
