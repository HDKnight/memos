import { create } from "@bufbuild/protobuf";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MemoFolderBadge from "@/components/MemoView/components/MemoFolderBadge";
import { MemoFilterProvider, useMemoFilterContext } from "@/contexts/MemoFilterContext";
import { getFolderViewPath } from "@/router/routes";
import { FolderSchema } from "@/types/proto/api/folder_service_pb";
import { type Memo, MemoSchema } from "@/types/proto/api/memo_service_pb";

const clients = vi.hoisted(() => ({ listFolders: vi.fn() }));
const place = vi.hoisted(() => ({ selectedSpaceName: undefined as string | undefined }));

vi.mock("@/connect", () => ({ folderServiceClient: clients }));
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => ({ name: "users/test" }) }));
vi.mock("@/contexts/SpaceContext", () => ({ useSpaceContext: () => place }));

const PERSONAL = [
  create(FolderSchema, { name: "folders/work", title: "Work" }),
  create(FolderSchema, { name: "folders/plans", title: "Plans", parent: "folders/work" }),
];
const SPACE = [create(FolderSchema, { name: "folders/specs", title: "Specs", space: "spaces/team" })];

const Probe = () => {
  const { filters } = useMemoFilterContext();
  const location = useLocation();
  return (
    <>
      <output data-testid="filters">{JSON.stringify(filters)}</output>
      <output data-testid="location">{`${location.pathname}${location.search}`}</output>
    </>
  );
};

const memoOf = (fields: Partial<Memo>) => create(MemoSchema, { name: "memos/1", ...fields } as Parameters<typeof create>[1]);

const renderBadge = (memo: Memo, initialEntry = "/") => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <MemoFilterProvider>
          <MemoFolderBadge memo={memo} />
          <Probe />
        </MemoFilterProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe("getFolderViewPath", () => {
  it("opens a personal folder on Home and a Space's folder on the Space's timeline", () => {
    const personal = new URL(getFolderViewPath("folders/work"), "http://memos.test");
    expect(personal.pathname).toBe("/");
    expect(personal.searchParams.get("filter")).toBe("folder:folders%2Fwork");

    const team = new URL(getFolderViewPath("folders/specs", "spaces/team"), "http://memos.test");
    expect(team.pathname).toBe("/spaces/team");
    expect(team.searchParams.get("filter")).toBe("folder:folders%2Fspecs");
  });
});

describe("MemoFolderBadge", () => {
  beforeEach(() => {
    place.selectedSpaceName = undefined;
    clients.listFolders.mockReset();
    clients.listFolders.mockImplementation(async ({ space }: { space: string }) => ({ folders: space ? SPACE : PERSONAL }));
  });

  it("shows the folder's path", async () => {
    renderBadge(memoOf({ folder: "folders/plans" }));

    const badge = await screen.findByRole("button", { name: "folder.folder: Work / Plans" });
    expect(badge).toHaveAttribute("title", "Work / Plans");
    expect(badge).toHaveClass("mu-badge", "mu-badge-outline");
  });

  it("shows nothing for a folder the viewer's list does not hold", async () => {
    renderBadge(memoOf({ folder: "folders/unknown" }));

    await waitFor(() => expect(clients.listFolders).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("opens the folder in place when the memo belongs to the place the list shows", async () => {
    renderBadge(memoOf({ folder: "folders/plans" }));

    fireEvent.click(await screen.findByRole("button", { name: "folder.folder: Work / Plans" }));
    expect(screen.getByTestId("filters")).toHaveTextContent('[{"factor":"folder","value":"folders/plans"}]');
    expect(screen.getByTestId("location").textContent?.startsWith("/?")).toBe(true);
  });

  it("goes to the memo's Space to open a folder of another place", async () => {
    renderBadge(memoOf({ folder: "folders/specs", space: "spaces/team" }));

    fireEvent.click(await screen.findByRole("button", { name: "folder.folder: Specs" }));
    await waitFor(() => expect(screen.getByTestId("location").textContent).toMatch(/^\/spaces\/team\?filter=/));
    expect(screen.getByTestId("filters")).toHaveTextContent('[{"factor":"folder","value":"folders/specs"}]');
  });

  it("leaves a memo's own page for its folder's list", async () => {
    renderBadge(memoOf({ folder: "folders/work" }), "/memos/1");

    fireEvent.click(await screen.findByRole("button", { name: "folder.folder: Work" }));
    await waitFor(() => expect(screen.getByTestId("location").textContent).toMatch(/^\/\?filter=/));
  });

  it("is never shown on a comment", () => {
    renderBadge(memoOf({ folder: "folders/work", parent: "memos/0" }));
    expect(clients.listFolders).not.toHaveBeenCalled();
  });
});
