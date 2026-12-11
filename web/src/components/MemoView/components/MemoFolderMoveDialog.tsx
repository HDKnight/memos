import { MemoFolderDialog } from "@/components/FolderPicker";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { useMoveMemoToFolder } from "../hooks/useMoveMemoToFolder";

interface MemoFolderMoveDialogProps {
  memo: Pick<Memo, "name" | "folder" | "space">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The card menu's "Move to folder": files the saved memo among the folders of its place, or takes it out of its folder. */
const MemoFolderMoveDialog = ({ memo, open, onOpenChange }: MemoFolderMoveDialogProps) => {
  const moveMemoToFolder = useMoveMemoToFolder(memo.name);

  const moveTo = async (folder: string | undefined) => {
    if (await moveMemoToFolder(folder)) onOpenChange(false);
  };

  return (
    <MemoFolderDialog
      open={open}
      onOpenChange={onOpenChange}
      space={memo.space || undefined}
      value={memo.folder || undefined}
      onConfirm={moveTo}
    />
  );
};

export default MemoFolderMoveDialog;
