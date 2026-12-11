import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";
import MemoFilters from "@/components/MemoFilters";
import { MemoFilterProvider } from "@/contexts/MemoFilterContext";

vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));
vi.mock("@/hooks/useCurrentUser", () => ({ default: () => undefined }));
vi.mock("@/hooks/useUserQueries", () => ({ useMemoViews: () => ({ data: [] }) }));
vi.mock("@/contexts/AppSidebarContext", () => ({ useAppSidebar: () => ({ setQuickFindOpen: vi.fn() }) }));

const search = `?${new URLSearchParams({ filter: "tagSearch:work,folder:folders%2Fabc" })}`;

const renderFilters = (hideFactors?: "folder"[]) =>
  render(
    <MemoryRouter initialEntries={[`/${search}`]}>
      <MemoFilterProvider>
        <MemoFilters hideFactors={hideFactors} />
      </MemoFilterProvider>
    </MemoryRouter>,
  );

describe("MemoFilters folder chip", () => {
  it("shows the folder as a chip on pages without a folder breadcrumb", () => {
    renderFilters();
    expect(screen.getByText("abc")).toBeInTheDocument();
    expect(screen.getByText("work")).toBeInTheDocument();
  });

  it("leaves out factors the page already shows", () => {
    renderFilters(["folder"]);
    expect(screen.queryByText("abc")).not.toBeInTheDocument();
    expect(screen.getByText("work")).toBeInTheDocument();
  });
});
