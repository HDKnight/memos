import { timestampDate } from "@bufbuild/protobuf/wkt";
import { type Location, type Memo, Visibility } from "@/types/proto/api/memo_service_pb";
import type { User } from "@/types/proto/api/user_service_pb";
import { canManageMemo } from "@/utils/user";
import { cacheService } from "./services/cacheService";
import { memoService } from "./services/memoService";
import { createInitialState, type EditorState } from "./state/types";

/**
 * Whether a session may place the memo in a Space of its own. Replies are never placed
 * independently: a comment's Space is its parent's. An edited top-level memo can change
 * its Space; a new one can unless its host fixes the target, such as composing inside a
 * Space.
 */
export const canChooseSpaceFor = ({
  memo,
  currentUser,
  parentMemoName,
  defaultSpace,
}: {
  memo?: Memo;
  currentUser: User | undefined;
  parentMemoName?: string;
  defaultSpace?: string;
}): boolean => (memo ? !memo.parent && canManageMemo(memo, currentUser) : !parentMemoName && !defaultSpace);

/**
 * The audience a new memo starts with, taken from where it is written: a comment takes
 * its parent's, a memo composed into a Space is for the Space's members, and anything
 * else takes the author's own default. The Space audience needs the parent's Space, which
 * only its members are given: without it the comment falls back to the author's default.
 */
export const defaultVisibilityFor = ({
  userDefault,
  space,
  parent,
}: {
  userDefault?: Visibility;
  /** The Space a new top-level memo is composed into. */
  space?: string;
  /** The memo a comment is written on, when a query holds it. */
  parent?: Pick<Memo, "visibility" | "space">;
}): Visibility | undefined => {
  if (!parent) return space ? Visibility.SPACE : userDefault;
  if (parent.visibility === Visibility.SPACE) return parent.space ? Visibility.SPACE : userDefault;
  return parent.visibility === Visibility.VISIBILITY_UNSPECIFIED ? userDefault : parent.visibility;
};

/**
 * The folder a new memo starts in: the one the list shows, which belongs to the place the
 * memo is written in. A draft placed in another Space through its own Space chooser is not
 * filed there.
 */
export const defaultFolderFor = ({
  defaultFolder,
  defaultSpace,
  draftSpace,
}: {
  defaultFolder?: string;
  /** The Space the host fixes for the new memo. */
  defaultSpace?: string;
  /** The Space the draft itself chose. */
  draftSpace?: string;
}): string | undefined => (draftSpace && draftSpace !== defaultSpace ? undefined : defaultFolder);

/**
 * The draft's folder once the list's folder changes from `previous` to `next`, or undefined to
 * leave the draft alone. A new memo follows the list, as it follows the calendar's day: a
 * folder the previous list put on the draft is replaced, a folder the user chose stays.
 */
export const followListFolder = ({
  previous,
  next,
  current,
  defaultSpace,
  draftSpace,
}: {
  previous?: string;
  next?: string;
  /** The draft's folder now. */
  current?: string;
  defaultSpace?: string;
  draftSpace?: string;
}): { folder?: string } | undefined => {
  if (current !== undefined && current !== previous) return undefined;
  return { folder: defaultFolderFor({ defaultFolder: next, defaultSpace, draftSpace }) };
};

export interface InitialEditorStateOptions {
  /** The memo being edited; its draft is never restored from the cache. */
  memo?: Memo;
  /** The persisted draft's key, for a new memo or comment. */
  draftKey: string;
  initialFocusMode?: boolean;
  defaultVisibility?: Visibility;
  defaultCreateTime?: Date;
  defaultLocation?: Location;
  /** Whether the draft may carry a Space of its own; a comment's Space is its parent's. */
  canChooseSpace?: boolean;
  /** Whether a new draft may be filed in a folder; a comment never is. */
  canChooseFolder?: boolean;
  /** The folder the host's list shows, in the place the new memo is written; see `defaultFolderFor`. */
  defaultFolder?: string;
}

/** A memo's update time as the string an edit draft is stamped with. */
export const memoUpdateTimeKey = (memo: Pick<Memo, "updateTime">): string =>
  memo.updateTime ? timestampDate(memo.updateTime).toISOString() : "";

/**
 * The draft store's first state, computed once when editing starts: the memo's own
 * fields for an edit, otherwise the persisted draft under `draftKey` over the host's
 * defaults. A cached `null` location is one the user removed, so the default does not
 * come back.
 */
export function initialEditorState({
  memo,
  draftKey,
  initialFocusMode = false,
  defaultVisibility,
  defaultCreateTime,
  defaultLocation,
  canChooseSpace = false,
  canChooseFolder = false,
  defaultFolder,
}: InitialEditorStateOptions): EditorState {
  const base = createInitialState(initialFocusMode);
  if (memo) {
    const fromMemo = memoService.fromMemo(memo);
    // An edit that was not finished, because the page reloaded or the server went away, left
    // its draft behind. It is restored over the memo; a draft with no base time is not one
    // of these and is dropped.
    const draft = cacheService.has(draftKey) ? cacheService.loadDraft(draftKey) : undefined;
    if (draft?.baseUpdateTime === undefined) {
      cacheService.clear(draftKey);
      return { ...base, ...fromMemo };
    }
    // A draft written before folders says nothing about one: the memo's folder stays while the draft keeps its Space.
    const folder =
      draft.folder !== undefined
        ? (draft.folder ?? undefined)
        : draft.space === fromMemo.metadata.space
          ? fromMemo.metadata.folder
          : undefined;
    return {
      ...base,
      ...fromMemo,
      content: draft.content,
      metadata: {
        ...fromMemo.metadata,
        attachments: draft.attachments,
        location: draft.location === null ? undefined : (draft.location ?? fromMemo.metadata.location),
        visibility: draft.visibility ?? fromMemo.metadata.visibility,
        space: draft.space,
        folder,
      },
      restoredEditDraft: { memoChanged: draft.baseUpdateTime !== memoUpdateTimeKey(memo), baseUpdateTime: draft.baseUpdateTime },
    };
  }
  const draft = cacheService.loadDraft(draftKey);
  const visibility = draft.visibility ?? defaultVisibility ?? base.metadata.visibility;
  const space = canChooseSpace ? draft.space : undefined;
  return {
    ...base,
    content: draft.content,
    metadata: {
      ...base.metadata,
      attachments: draft.attachments.length > 0 ? draft.attachments : base.metadata.attachments,
      location: draft.location === null ? undefined : (draft.location ?? defaultLocation),
      visibility,
      space,
      folder: canChooseFolder ? (draft.folder ?? defaultFolderFor({ defaultFolder, draftSpace: space })) : undefined,
    },
    timestamps: defaultCreateTime ? { createTime: defaultCreateTime, updateTime: defaultCreateTime } : base.timestamps,
  };
}
