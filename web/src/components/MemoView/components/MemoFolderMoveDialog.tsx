import { MemoFolderDialog } from "@/components/FolderPicker";
import { useUpdateMemo } from "@/hooks/useMemoQueries";
import { handleError } from "@/lib/error";
import { showErrorToast, toast } from "@/lib/toast";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { useTranslate } from "@/utils/i18n";

interface MemoFolderMoveDialogProps {
  memo: Pick<Memo, "name" | "folder" | "space">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The card menu's "Move to folder": files the saved memo among the folders of its place, or takes it out of its folder. */
const MemoFolderMoveDialog = ({ memo, open, onOpenChange }: MemoFolderMoveDialogProps) => {
  const t = useTranslate();
  const { mutateAsync: updateMemo } = useUpdateMemo(memo.name);

  const moveTo = async (folder: string | undefined) => {
    try {
      await updateMemo({ update: { name: memo.name, folder: folder ?? "" }, updateMask: ["folder"] });
    } catch (error: unknown) {
      handleError(error, showErrorToast, { context: "Move memo to folder", fallbackMessage: t("common.error-occurred") });
      return;
    }
    toast.add({ title: t("memo.moved"), type: "success" });
    onOpenChange(false);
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
