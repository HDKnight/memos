import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import MemoHeader from "@/components/MemoView/components/MemoHeader";
import { User_Role } from "@/types/proto/api/user_service_pb";

const state = vi.hoisted(() => ({
  memo: {} as Record<string, unknown>,
  currentUser: undefined as { name: string; role?: number } | undefined,
  isArchived: false,
  readonly: false,
}));

vi.mock("@/components/RelativeTime", () => ({ default: () => <>time</> }));
vi.mock("@/components/MemoActionMenu", () => ({
  default: ({ onMoveToFolder }: { onMoveToFolder?: () => void }) => (onMoveToFolder ? <span data-testid="files" /> : null),
}));
vi.mock("@/components/MemoReactionListView", () => ({ ReactionSelector: () => null }));
vi.mock("@/components/MemoView/components/MemoSpaceBadge", () => ({ default: () => null }));
vi.mock("@/components/MemoView/components/MemoFolderBadge", () => ({ default: () => null }));
vi.mock("@/components/MemoView/components/MemoFolderMoveDialog", () => ({ default: () => null }));
vi.mock("@/contexts/NewMemoContext", () => ({ useNewMemo: () => ({ newMemoName: undefined }) }));
vi.mock("@/i18n", () => ({ default: { language: "en" } }));
vi.mock("@/utils/i18n", () => ({ useTranslate: () => (key: string) => key }));
vi.mock("@/components/MemoView/MemoViewContext", () => ({
  useMemoViewContext: () => ({
    memo: state.memo,
    creator: undefined,
    currentUser: state.currentUser,
    parentPage: "/",
    isArchived: state.isArchived,
    readonly: state.readonly,
    pending: undefined,
    isEditing: false,
    openEditor: vi.fn(),
  }),
  useMemoViewDerived: () => ({
    createTime: undefined,
    updateTime: undefined,
    displayTime: new Date("2026-08-26T00:00:00Z"),
    isDisplayingUpdatedTime: false,
    relativeTimeFormat: "auto",
  }),
}));

const offersFiling = (memo: Record<string, unknown>) => {
  state.memo = { name: "memos/1", visibility: 1, creator: "users/alice", ...memo };
  const { unmount } = render(
    <MemoryRouter>
      <MemoHeader />
    </MemoryRouter>,
  );
  const shown = screen.queryByTestId("files") !== null;
  unmount();
  return shown;
};

describe("MemoHeader's Move to folder", () => {
  beforeEach(() => {
    state.currentUser = { name: "users/alice", role: User_Role.USER };
    state.isArchived = false;
    state.readonly = false;
  });

  it("is offered to the author", () => {
    expect(offersFiling({})).toBe(true);
    expect(offersFiling({ space: "spaces/team" })).toBe(true);
  });

  it("is not offered on someone else's memo, a comment, an archived or a read-only memo", () => {
    state.currentUser = { name: "users/bob", role: User_Role.USER };
    expect(offersFiling({ space: "spaces/team" })).toBe(false);

    state.currentUser = { name: "users/alice", role: User_Role.USER };
    expect(offersFiling({ parent: "memos/0" })).toBe(false);
    state.isArchived = true;
    expect(offersFiling({})).toBe(false);
    state.isArchived = false;
    state.readonly = true;
    expect(offersFiling({})).toBe(false);
  });

  it("lets an admin file a Space's memo, but not someone's personal memo", () => {
    state.currentUser = { name: "users/root", role: User_Role.ADMIN };
    expect(offersFiling({ space: "spaces/team" })).toBe(true);
    expect(offersFiling({})).toBe(false);
  });
});
