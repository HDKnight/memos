import { FolderIcon } from "lucide-react";
import {
  METADATA_ROW_BOX_CLASSES,
  METADATA_ROW_TEXT_CLASSES,
  MetadataRowIconSlot,
  MetadataRowRemoveControl,
} from "@/components/MemoMetadata/MetadataSection";
import { useFolders } from "@/hooks/useFolderQueries";
import { folderPathLabel } from "@/lib/folder-tree";
import { useTranslate } from "@/utils/i18n";

interface EditorFolderRowProps {
  folder: string;
  /** The Space the folder belongs to; undefined for the author's personal folders. */
  space?: string;
  onRemove?: () => void;
}

/** The draft's folder as one metadata row, read as its path. A folder not in the list yet reads as "Folder". */
export const EditorFolderRow = ({ folder, space, onRemove }: EditorFolderRowProps) => {
  const t = useTranslate();
  const { data: folders } = useFolders(space);
  const label = (folders && folderPathLabel(folders, folder)) ?? t("folder.folder");

  return (
    <div className={METADATA_ROW_BOX_CLASSES}>
      <MetadataRowIconSlot icon={FolderIcon} />
      <span className={METADATA_ROW_TEXT_CLASSES} title={label}>
        {label}
      </span>
      {onRemove && <MetadataRowRemoveControl label={t("folder.remove-from")} onClick={onRemove} />}
    </div>
  );
};
