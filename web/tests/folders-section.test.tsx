import { create } from "@bufbuild/protobuf";
import { Code, ConnectError } from "@connectrpc/connect";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import FoldersSection from "@/components/AppSidebar/FoldersSection";
import { MemoFilterProvider, useMemoFilterContext } from "@/contexts/MemoFilterContext";
import { FolderSchema } from "@/types/proto/api/folder_service_pb";

const clients = vi.hoisted(() => ({
  listFolders: vi.fn(),
  createFolder: vi.fn(),
  updateFolder: vi.fn(),
  deleteFolder: vi.fn(),
}));
const toasts = vi.hoisted(() => ({ showErrorToast: vi.fn() }));

vi.mock("@/connect", () => ({ folderServiceClient: clients }));
vi.mock("@/lib/toast", () => ({ showErrorToast: toasts.showErrorToast, toast: { add: vi.fn() } }));
vi.mock("@/contexts/SpaceContext", () => ({ useSpaceContext: () => ({ selectedSpaceName: undefined }) }));
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));

const FOLDERS = [
  create(FolderSchema, { name: "folders/work", title: "Work" }),
  create(FolderSchema, { name: "folders/plans", title: "Plans", parent: "folders/work" }),
  create(FolderSchema, { name: "folders/home", title: "Home" }),
];

const FilterProbe = () => {
  const { filters } = useMemoFilterContext();
  return <output data-testid="filters">{JSON.stringify(filters)}</output>;
};

const renderSection = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <MemoFilterProvider>
          <FoldersSection />
          <FilterProbe />
        </MemoFilterProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("FoldersSection", () => {
  beforeEach(() => {
    localStorage.clear();
    for (const client of Object.values(clients)) client.mockReset();
    toasts.showErrorToast.mockReset();
    clients.listFolders.mockResolvedValue({ folders: FOLDERS });
  });

  it("renders the personal folder tree with collapsed branches", async () => {
    renderSection();

    expect(await screen.findByRole("tree", { name: "folder.folders" })).toBeInTheDocument();
    expect(clients.listFolders).toHaveBeenCalledWith({ space: "" });
    expect(screen.getAllByRole("treeitem").map((row) => row.textContent)).toEqual(["Home", "Work"]);
    expect(screen.queryByText("Plans")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "common.expand Work" }));
    expect(screen.getByText("Plans")).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem("folder-tree-expanded") ?? "[]")).toEqual(["folders/work"]);
  });

  it("filters the list by the clicked folder and clears it on a second click", async () => {
    renderSection();

    fireEvent.click(await screen.findByRole("button", { name: "Home" }));
    expect(screen.getByTestId("filters")).toHaveTextContent('[{"factor":"folder","value":"folders/home"}]');
    expect(screen.getByRole("button", { name: "Home" })).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(screen.getByRole("button", { name: "Work" }));
    expect(screen.getByTestId("filters")).toHaveTextContent('[{"factor":"folder","value":"folders/work"}]');

    fireEvent.click(screen.getByRole("button", { name: "Work" }));
    expect(screen.getByTestId("filters")).toHaveTextContent("[]");
  });

  it("asks to empty a folder that still holds content", async () => {
    clients.deleteFolder.mockRejectedValue(new ConnectError("folder still holds folders or memos", Code.FailedPrecondition));
    renderSection();

    fireEvent.click(await screen.findByRole("button", { name: "common.more Work" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "folder.delete" }));
    const confirm = await screen.findByRole("alertdialog");
    fireEvent.click(within(confirm).getByRole("button", { name: "folder.delete" }));

    await waitFor(() => expect(toasts.showErrorToast).toHaveBeenCalledWith("folder.not-empty"));
    expect(clients.deleteFolder).toHaveBeenCalledWith({ name: "folders/work" });
  });

  it("creates a top-level folder from the section action", async () => {
    clients.createFolder.mockResolvedValue(create(FolderSchema, { name: "folders/new", title: "Ideas" }));
    renderSection();

    fireEvent.click(await screen.findByRole("button", { name: "folder.create" }));
    fireEvent.change(await screen.findByPlaceholderText("folder.title-placeholder"), { target: { value: "  Ideas " } });
    fireEvent.click(screen.getByRole("button", { name: "common.create" }));

    await waitFor(() => expect(clients.createFolder).toHaveBeenCalledWith({ folder: expect.objectContaining({ title: "Ideas" }) }));
  });
});
