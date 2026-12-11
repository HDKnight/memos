import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MemoFolderMoveDialog from "@/components/MemoView/components/MemoFolderMoveDialog";

const mocks = vi.hoisted(() => ({
  updateMemo: vi.fn(),
  showErrorToast: vi.fn(),
  toastAdd: vi.fn(),
  dialogProps: undefined as { onConfirm: (folder?: string) => Promise<void>; space?: string; value?: string } | undefined,
}));

vi.mock("@/hooks/useMemoQueries", () => ({ useUpdateMemo: () => ({ mutateAsync: mocks.updateMemo }) }));
vi.mock("@/lib/toast", () => ({ showErrorToast: mocks.showErrorToast, toast: { add: mocks.toastAdd } }));
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));
vi.mock("@/components/FolderPicker", () => ({
  MemoFolderDialog: (props: typeof mocks.dialogProps) => {
    mocks.dialogProps = props;
    return null;
  },
}));

const renderDialog = () => {
  const onOpenChange = vi.fn();
  render(<MemoFolderMoveDialog memo={{ name: "memos/1", folder: "folders/a", space: "spaces/team" }} open onOpenChange={onOpenChange} />);
  return onOpenChange;
};

describe("MemoFolderMoveDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.updateMemo.mockResolvedValue({});
  });

  it("offers the folders of the memo's Space, starting from its folder", () => {
    renderDialog();
    expect(mocks.dialogProps).toMatchObject({ space: "spaces/team", value: "folders/a" });
  });

  it("moves the memo with the folder mask and closes", async () => {
    const onOpenChange = renderDialog();
    await mocks.dialogProps?.onConfirm("folders/b");

    expect(mocks.updateMemo).toHaveBeenCalledWith({ update: { name: "memos/1", folder: "folders/b" }, updateMask: ["folder"] });
    expect(mocks.toastAdd).toHaveBeenCalledWith(expect.objectContaining({ title: "memo.moved" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("takes the memo out of its folder with an empty name", async () => {
    renderDialog();
    await mocks.dialogProps?.onConfirm(undefined);
    expect(mocks.updateMemo).toHaveBeenCalledWith({ update: { name: "memos/1", folder: "" }, updateMask: ["folder"] });
  });

  it("stays open and says why when the move fails", async () => {
    mocks.updateMemo.mockRejectedValue(new Error("refused"));
    const onOpenChange = renderDialog();
    await mocks.dialogProps?.onConfirm("folders/b");

    expect(mocks.showErrorToast).toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
