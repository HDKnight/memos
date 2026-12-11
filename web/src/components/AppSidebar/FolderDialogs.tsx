import { Code } from "@connectrpc/connect";
import { Button, Dialog, Field, Input } from "@usememos/ui";
import { type FormEvent, useEffect, useState } from "react";
import { handleError, hasConnectCode } from "@/lib/error";
import { showErrorToast } from "@/lib/toast";
import { useTranslate } from "@/utils/i18n";

/** The server rejects a sibling with the same title as an invalid argument; this is the message it uses. */
export const isFolderTitleConflict = (error: unknown): boolean =>
  hasConnectCode(error, Code.InvalidArgument) && error.rawMessage.includes("already uses this title");

/** The server refuses a parent of another place, or the folder itself or a descendant, as an invalid argument naming the parent. */
export const isFolderInvalidParent = (error: unknown): boolean =>
  hasConnectCode(error, Code.InvalidArgument) && /parent|move into itself/.test(error.rawMessage);

/** Toasts a failed folder change in words the user can act on. */
export const reportFolderError = (error: unknown, t: ReturnType<typeof useTranslate>, context: string) => {
  if (hasConnectCode(error, Code.FailedPrecondition)) {
    showErrorToast(t("folder.not-empty"));
  } else if (isFolderTitleConflict(error)) {
    showErrorToast(t("folder.title-conflict"));
  } else if (isFolderInvalidParent(error)) {
    showErrorToast(t("folder.invalid-parent"));
  } else {
    handleError(error, showErrorToast, { context });
  }
};

interface FolderTitleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  heading: string;
  submitLabel: string;
  initialTitle?: string;
  /** Resolves when saved; a sibling title conflict is shown under the field, other failures as a toast. */
  onSubmit: (title: string) => Promise<void>;
}

/** Names a new folder or renames one. */
export const FolderTitleDialog = ({ open, onOpenChange, heading, submitLabel, initialTitle = "", onSubmit }: FolderTitleDialogProps) => {
  const t = useTranslate();
  const [title, setTitle] = useState(initialTitle);
  const [conflict, setConflict] = useState(false);
  const [pending, setPending] = useState(false);
  const trimmed = title.trim();

  useEffect(() => {
    if (open) {
      setTitle(initialTitle);
      setConflict(false);
    }
  }, [open, initialTitle]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!trimmed || pending) return;
    setPending(true);
    try {
      await onSubmit(trimmed);
      onOpenChange(false);
    } catch (error) {
      if (isFolderTitleConflict(error)) {
        setConflict(true);
      } else {
        reportFolderError(error, t, heading);
      }
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={(nextOpen: boolean) => !pending && onOpenChange(nextOpen)}>
      <Dialog.Popup closeLabel={t("common.close")} className="w-[min(28rem,calc(100vw-2rem))]">
        <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
          <Dialog.Title>{heading}</Dialog.Title>
          <Field.Root invalid={conflict}>
            <Field.Label>{t("common.name")}</Field.Label>
            <Input
              value={title}
              onChange={(event) => {
                setTitle(event.target.value);
                setConflict(false);
              }}
              placeholder={t("folder.title-placeholder")}
              autoComplete="off"
              autoFocus
            />
            {conflict && (
              <Field.Error match role="alert">
                {t("folder.title-conflict")}
              </Field.Error>
            )}
          </Field.Root>
          <Dialog.Footer>
            <Button type="button" variant="ghost" disabled={pending} onClick={() => onOpenChange(false)}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" type="submit" loading={pending} loadingLabel={submitLabel} disabled={!trimmed || conflict}>
              {submitLabel}
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Popup>
    </Dialog.Root>
  );
};
