import { Button, Dialog, Spinner } from "@usememos/ui";
import { CheckIcon, FolderIcon, type LucideIcon, MinusIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useFolders } from "@/hooks/useFolderQueries";
import { buildFolderTree, type FolderNode } from "@/lib/folder-tree";
import { cn } from "@/lib/utils";
import type { Folder } from "@/types/proto/api/folder_service_pb";
import { useTranslate } from "@/utils/i18n";

const INDENT_STEP = 16;

const PICKER_ROW_CLASSES =
  "flex h-8 w-full min-w-0 shrink-0 items-center gap-2 rounded-mu-sm pe-2 text-start mu-body transition-colors border border-transparent mu-focus focus-visible:border-mu-focus";

interface PickerRowProps {
  icon: LucideIcon;
  label: string;
  depth: number;
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
}

const PickerRow = ({ icon: Icon, label, depth, selected, disabled, onClick }: PickerRowProps) => (
  <button
    type="button"
    aria-pressed={selected}
    disabled={disabled}
    onClick={onClick}
    className={cn(
      PICKER_ROW_CLASSES,
      disabled
        ? "cursor-not-allowed text-mu-text-disabled"
        : selected
          ? "bg-mu-hover text-mu-text"
          : "text-mu-text-secondary hover:bg-mu-hover hover:text-mu-text",
    )}
    style={{ paddingInlineStart: 8 + depth * INDENT_STEP }}
  >
    <Icon aria-hidden="true" className={cn("mu-icon shrink-0", selected ? "text-mu-primary" : "text-mu-text-secondary/70")} />
    <span className="min-w-0 flex-1 truncate">{label}</span>
    {selected && <CheckIcon aria-hidden="true" className="mu-icon-sm shrink-0 text-mu-primary" />}
  </button>
);

interface FolderPickerProps {
  folders: readonly Folder[];
  /** The chosen folder's name; undefined means the root option. */
  value?: string;
  rootLabel: string;
  /** Folders that cannot be chosen, such as a folder being moved and its own subtree. */
  isDisabled?: (folder: Folder) => boolean;
  onSelect: (name: string | undefined) => void;
}

/** Every folder of one scope as an indented list, headed by a root option (top level, or no folder). */
export const FolderPicker = ({ folders, value, rootLabel, isDisabled, onSelect }: FolderPickerProps) => {
  const tree = useMemo(() => buildFolderTree(folders), [folders]);
  // A chosen folder the list no longer holds (deleted, or out of reach) reads as the root option.
  const rootSelected = value === undefined || !folders.some((folder) => folder.name === value);
  const renderNodes = (nodes: FolderNode[]) =>
    nodes.map((node) => (
      <div key={node.folder.name} className="contents">
        <PickerRow
          icon={FolderIcon}
          label={node.folder.title}
          depth={node.depth}
          selected={value === node.folder.name}
          disabled={isDisabled?.(node.folder)}
          onClick={() => onSelect(node.folder.name)}
        />
        {renderNodes(node.children)}
      </div>
    ));

  return (
    <div className="flex max-h-80 flex-col gap-0.5 overflow-y-auto">
      <PickerRow icon={MinusIcon} label={rootLabel} depth={0} selected={rootSelected} onClick={() => onSelect(undefined)} />
      {renderNodes(tree)}
    </div>
  );
};

interface FolderPickerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Moving a folder offers the top level as its root; moving a memo offers no folder. */
  purpose: "move-folder" | "move-memo";
  folders: readonly Folder[];
  /** The folder list is still loading, or could not be loaded; nothing can be chosen then. */
  status?: "loading" | "error";
  value?: string;
  isDisabled?: (folder: Folder) => boolean;
  onConfirm: (name: string | undefined) => void | Promise<void>;
}

export const FolderPickerDialog = ({
  open,
  onOpenChange,
  purpose,
  folders,
  status,
  value,
  isDisabled,
  onConfirm,
}: FolderPickerDialogProps) => {
  const t = useTranslate();
  const [selected, setSelected] = useState<string | undefined>(value);
  const [pending, setPending] = useState(false);
  const title = purpose === "move-memo" ? t("folder.move-memo") : t("folder.move");
  const rootLabel = purpose === "move-memo" ? t("folder.none") : t("folder.move-to-root");

  useEffect(() => {
    if (open) setSelected(value);
  }, [open, value]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (pending) return;
    onOpenChange(nextOpen);
  };

  const handleConfirm = async () => {
    setPending(true);
    try {
      await onConfirm(selected);
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Popup closeLabel={t("common.close")} className="w-[min(32rem,calc(100vw-2rem))]">
        <div className="flex flex-col gap-4">
          <Dialog.Title>{title}</Dialog.Title>
          {status === "loading" ? (
            <div className="flex h-8 items-center gap-2 px-2 mu-body text-mu-text-secondary">
              <Spinner label={t("folder.loading")} />
              <span>{t("folder.loading")}</span>
            </div>
          ) : status === "error" ? (
            <p className="px-2 mu-body text-mu-text-secondary">{t("folder.load-error")}</p>
          ) : (
            <div className="flex flex-col gap-2">
              <FolderPicker folders={folders} value={selected} rootLabel={rootLabel} isDisabled={isDisabled} onSelect={setSelected} />
              {folders.length === 0 && <p className="px-2 mu-caption text-mu-text-secondary">{t("folder.empty")}</p>}
            </div>
          )}
          <Dialog.Footer>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              loading={pending}
              loadingLabel={t("common.save")}
              disabled={selected === value || status !== undefined}
              onClick={handleConfirm}
            >
              {t("common.save")}
            </Button>
          </Dialog.Footer>
        </div>
      </Dialog.Popup>
    </Dialog.Root>
  );
};

const NO_FOLDERS: Folder[] = [];

interface MemoFolderDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** The memo's Space, whose folders are offered; without one, the author's personal folders. */
  space?: string;
  value?: string;
  onConfirm: (name: string | undefined) => void | Promise<void>;
}

/** Files a memo in one of the folders of its place, or in none. The folders load when the dialog opens. */
export const MemoFolderDialog = ({ open, onOpenChange, space, value, onConfirm }: MemoFolderDialogProps) => {
  const { data: folders = NO_FOLDERS, isPending, isError } = useFolders(space, { enabled: open });
  return (
    <FolderPickerDialog
      open={open}
      onOpenChange={onOpenChange}
      purpose="move-memo"
      folders={folders}
      status={isError ? "error" : isPending ? "loading" : undefined}
      value={value}
      onConfirm={onConfirm}
    />
  );
};
