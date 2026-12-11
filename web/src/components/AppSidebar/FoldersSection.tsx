import { Code } from "@connectrpc/connect";
import { Button, Tooltip } from "@usememos/ui";
import { PlusIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import ConfirmDialog from "@/components/ConfirmDialog";
import { FolderPickerDialog } from "@/components/FolderPicker";
import { useMemoFilterContext } from "@/contexts/MemoFilterContext";
import { useSpaceContext } from "@/contexts/SpaceContext";
import { useDelayedFlag, useLocalStorage } from "@/hooks";
import useCurrentUser from "@/hooks/useCurrentUser";
import { useCreateFolder, useDeleteFolder, useFolders, useUpdateFolder } from "@/hooks/useFolderQueries";
import { hasConnectCode } from "@/lib/error";
import { canDropMemo, type DropZone, type FolderDropTarget, planFolderDrop } from "@/lib/folder-drop";
import { buildFolderTree, type FolderNode, folderPath, isDescendantOrSelf } from "@/lib/folder-tree";
import { draggedMemo } from "@/lib/memo-drag";
import { cn } from "@/lib/utils";
import type { Folder } from "@/types/proto/api/folder_service_pb";
import { useTranslate } from "@/utils/i18n";
import { FolderTitleDialog, reportFolderError } from "./FolderDialogs";
import FolderTreeRow, { type FolderRowDnd } from "./FolderTreeRow";
import SidebarSection from "./SidebarSection";

const NO_FOLDERS: Folder[] = [];
const NO_EXPANDED: string[] = [];
/** Marks a drag that carries a folder of this tree; its data is the folder's name. */
const FOLDER_DRAG_TYPE = "application/x-memos-folder";
const EXPAND_ON_HOVER_MS = 600;

const findNode = (nodes: FolderNode[], name: string): FolderNode | undefined => {
  for (const node of nodes) {
    if (node.folder.name === name) return node;
    const found = findNode(node.children, name);
    if (found) return found;
  }
  return undefined;
};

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
  const currentUser = useCurrentUser();
  // The dragged folder: the ref answers hovers at once, the state redraws a frame later (a changed
  // DOM inside dragstart can cancel the drag).
  const dragSource = useRef<string | undefined>(undefined);
  const [dragging, setDragging] = useState<string>();
  const [hover, setHover] = useState<FolderDropTarget>();
  const expandTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(expandTimer.current), []);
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

  const clearDrag = () => {
    dragSource.current = undefined;
    window.clearTimeout(expandTimer.current);
    setDragging(undefined);
    setHover(undefined);
  };

  const handleHover = (target?: { folder: string; zone: DropZone }) => {
    setHover(target);
    window.clearTimeout(expandTimer.current);
    // Holding a drag over a closed branch opens it, so a folder can be dropped deeper.
    const node = target?.zone === "inside" ? findNode(tree, target.folder) : undefined;
    if (node && node.children.length > 0 && !expanded.has(node.folder.name)) {
      expandTimer.current = window.setTimeout(() => expand(node.folder.name), EXPAND_ON_HOVER_MS);
    }
  };

  const dropFolder = async (source: string, target: FolderDropTarget) => {
    const plan = planFolderDrop(folders, source, target);
    const folder = folders.find((item) => item.name === source);
    if (!plan || !folder) return;
    const parentChanged = (folder.parent || undefined) !== plan.parent;
    try {
      await updateFolder.mutateAsync({
        folder: { ...folder, parent: plan.parent ?? "", sortOrder: plan.sortOrder },
        updateMask: parentChanged ? ["parent", "sort_order"] : ["sort_order"],
      });
      for (const update of plan.updates) {
        const sibling = folders.find((item) => item.name === update.name);
        if (sibling) await updateFolder.mutateAsync({ folder: { ...sibling, sortOrder: update.sortOrder }, updateMask: ["sort_order"] });
      }
      if (plan.parent) expand(plan.parent);
    } catch (error) {
      reportFolderError(error, t, t("folder.move"));
    }
  };

  const dnd: FolderRowDnd = {
    hover: hover === "root" ? undefined : hover,
    dragging,
    onDragStart: (folder, event) => {
      event.dataTransfer.setData(FOLDER_DRAG_TYPE, folder.name);
      event.dataTransfer.effectAllowed = "move";
      dragSource.current = folder.name;
      window.setTimeout(() => dragSource.current === folder.name && setDragging(folder.name));
    },
    onDragEnd: clearDrag,
    accept: (folder, zone, event) => {
      const memo = draggedMemo(event);
      if (memo) return canDropMemo(memo, folder, currentUser) ? "inside" : undefined;
      const source = dragSource.current;
      if (!source || !event.dataTransfer.types.includes(FOLDER_DRAG_TYPE)) return undefined;
      return planFolderDrop(folders, source, { folder: folder.name, zone }) ? zone : undefined;
    },
    onHover: handleHover,
    onDrop: (folder, zone, event) => {
      const memo = draggedMemo(event);
      const source = dragSource.current;
      clearDrag();
      if (memo) {
        void memo.fileInto(folder.name);
      } else if (source) {
        void dropFolder(source, { folder: folder.name, zone });
      }
    },
  };

  const rootDropAllowed = !!dragging && !!planFolderDrop(folders, dragging, "root");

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
              dnd={dnd}
            />
          ))}
          {dragging && (
            // Only while a folder is dragged: the end of the top level, which no row's edge reaches inside a deep branch.
            <div
              data-drop-zone={hover === "root" ? "root" : undefined}
              onDragOver={(event) => {
                if (!rootDropAllowed || !event.dataTransfer.types.includes(FOLDER_DRAG_TYPE)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                if (hover !== "root") {
                  window.clearTimeout(expandTimer.current);
                  setHover("root");
                }
              }}
              onDragLeave={() => hover === "root" && setHover(undefined)}
              onDrop={(event) => {
                const source = dragSource.current;
                if (!rootDropAllowed || !source) return;
                event.preventDefault();
                clearDrag();
                void dropFolder(source, "root");
              }}
              className={cn(
                "flex h-7 items-center rounded-mu-md border border-dashed ps-2 mu-caption transition-colors",
                !rootDropAllowed
                  ? "border-mu-line/60 text-mu-text-secondary/60"
                  : hover === "root"
                    ? "border-mu-primary bg-mu-primary/12 text-mu-text"
                    : "border-mu-line text-mu-text-secondary",
              )}
            >
              {t("folder.move-to-root")}
            </div>
          )}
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
