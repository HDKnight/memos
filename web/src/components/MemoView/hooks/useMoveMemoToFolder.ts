import { useUpdateMemo } from "@/hooks/useMemoQueries";
import { handleError } from "@/lib/error";
import { showErrorToast, toast } from "@/lib/toast";
import { useTranslate } from "@/utils/i18n";

/** Files a saved memo into `folder`, or takes it out of its folder with undefined; resolves whether the server took it. */
export const useMoveMemoToFolder = (name: string) => {
  const t = useTranslate();
  const { mutateAsync: updateMemo } = useUpdateMemo(name);

  return async (folder: string | undefined): Promise<boolean> => {
    try {
      await updateMemo({ update: { name, folder: folder ?? "" }, updateMask: ["folder"] });
    } catch (error: unknown) {
      handleError(error, showErrorToast, { context: "Move memo to folder", fallbackMessage: t("common.error-occurred") });
      return false;
    }
    toast.add({ title: t("memo.moved"), type: "success" });
    return true;
  };
};
