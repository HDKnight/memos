import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FolderPicker, FolderPickerDialog, MemoFolderDialog } from "@/components/FolderPicker";
import { FolderSchema } from "@/types/proto/api/folder_service_pb";

const clients = vi.hoisted(() => ({ listFolders: vi.fn() }));

vi.mock("@/connect", () => ({ folderServiceClient: clients }));
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => ({ name: "users/test" }) }));

const FOLDERS = [
  create(FolderSchema, { name: "folders/work", title: "Work" }),
  create(FolderSchema, { name: "folders/plans", title: "Plans", parent: "folders/work" }),
  create(FolderSchema, { name: "folders/home", title: "Home" }),
];

const withQueries = (children: ReactNode) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
};

const rowLabels = () => screen.getAllByRole("button", { pressed: undefined }).map((row) => row.textContent);

describe("FolderPicker", () => {
  it("lists every folder as a tree under the root option", () => {
    const onSelect = vi.fn();
    render(<FolderPicker folders={FOLDERS} rootLabel="folder.none" onSelect={onSelect} />);

    expect(rowLabels()).toEqual(["folder.none", "Home", "Work", "Plans"]);
    expect(screen.getByRole("button", { name: "folder.none" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Plans" }).style.paddingInlineStart).toBe("24px");

    fireEvent.click(screen.getByRole("button", { name: "Plans" }));
    expect(onSelect).toHaveBeenCalledWith("folders/plans");
    fireEvent.click(screen.getByRole("button", { name: "folder.none" }));
    expect(onSelect).toHaveBeenLastCalledWith(undefined);
  });

  it("marks the chosen folder and disables the ones that cannot be chosen", () => {
    render(
      <FolderPicker
        folders={FOLDERS}
        value="folders/home"
        rootLabel="folder.none"
        isDisabled={(folder) => folder.name === "folders/work"}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByRole("button", { name: "Home" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Work" })).toBeDisabled();
  });
});

describe("FolderPicker with a folder the list does not hold", () => {
  it("marks the root option, so the stale folder can be cleared", () => {
    const onSelect = vi.fn();
    render(<FolderPicker folders={FOLDERS} value="folders/gone" rootLabel="folder.none" onSelect={onSelect} />);
    expect(screen.getByRole("button", { name: "folder.none" })).toHaveAttribute("aria-pressed", "true");
  });

  it("lets the dialog clear it", async () => {
    const onConfirm = vi.fn();
    render(
      <FolderPickerDialog open onOpenChange={vi.fn()} purpose="move-memo" folders={FOLDERS} value="folders/gone" onConfirm={onConfirm} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "folder.none" }));
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith(undefined));
  });
});

describe("FolderPickerDialog", () => {
  it("saves the chosen folder for a memo", async () => {
    const onConfirm = vi.fn();
    render(<FolderPickerDialog open onOpenChange={vi.fn()} purpose="move-memo" folders={FOLDERS} onConfirm={onConfirm} />);

    expect(screen.getByRole("dialog", { name: "folder.move-memo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "common.save" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Home" }));
    fireEvent.click(screen.getByRole("button", { name: "common.save" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith("folders/home"));
  });

  it("says so while the folders load, when they fail, and when there are none", () => {
    const props = { open: true, onOpenChange: vi.fn(), purpose: "move-memo" as const, onConfirm: vi.fn() };
    const { rerender } = render(<FolderPickerDialog {...props} folders={[]} status="loading" />);
    expect(screen.getByText("folder.loading")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "folder.none" })).toBeNull();

    rerender(<FolderPickerDialog {...props} folders={[]} status="error" />);
    expect(screen.getByText("folder.load-error")).toBeInTheDocument();

    rerender(<FolderPickerDialog {...props} folders={[]} />);
    expect(screen.getByRole("button", { name: "folder.none" })).toBeInTheDocument();
    expect(screen.getByText("folder.empty")).toBeInTheDocument();
  });
});

describe("MemoFolderDialog", () => {
  beforeEach(() => {
    clients.listFolders.mockReset();
    clients.listFolders.mockResolvedValue({ folders: FOLDERS });
  });

  it("offers the folders of the memo's place only once it opens", async () => {
    const { rerender } = render(
      withQueries(<MemoFolderDialog open={false} onOpenChange={vi.fn()} space="spaces/work" onConfirm={vi.fn()} />),
    );
    expect(clients.listFolders).not.toHaveBeenCalled();

    rerender(withQueries(<MemoFolderDialog open onOpenChange={vi.fn()} space="spaces/work" onConfirm={vi.fn()} />));
    expect(await screen.findByRole("button", { name: "Work" })).toBeInTheDocument();
    expect(clients.listFolders).toHaveBeenCalledWith({ space: "spaces/work" });
  });
});
