import { User, User_Role } from "@/types/proto/api/user_service_pb";

export const isSuperUser = (user: User | undefined) => {
  return user && user.role === User_Role.ADMIN;
};

/**
 * Whether the user holds author-level authority over a memo: its creator, or an
 * instance admin, who is the superuser for named memo operations on the server.
 */
export const canManageMemo = (memo: { creator: string }, user: User | undefined): boolean => {
  return !!user && (memo.creator === user.name || !!isSuperUser(user));
};

/**
 * Whether the user may file a memo among the folders of `space`: its author, or an instance
 * admin for a Space's folders. Folders outside every Space are their creator's own, so a memo
 * there is filed by its author only.
 */
export const canFileMemoIn = (memo: { creator: string }, space: string | undefined, user: User | undefined): boolean =>
  !!user && (memo.creator === user.name || (Boolean(space) && !!isSuperUser(user)));

/** Whether the user may change an attachment's content: its uploader, or an instance admin. */
export const canManageAttachment = (attachment: { creator: string }, user: User | undefined): boolean => canManageMemo(attachment, user);
