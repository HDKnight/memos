# Nested Folders Design

Status: Unreleased

Date: 2026-12-11

Related design: [Multi-Spaces](multi-spaces.md)

## Summary

Folders group memos inside one Space, or among a user's own memos outside any Space. Folders nest without a depth limit. A
memo sits in at most one folder, or in none. Opening a folder lists the memos of that folder and of all its descendants.

Folders are an organizing tool within a place. Spaces stay flat and are not folders: a Space still decides membership and the
`SPACE` audience, while a folder only decides where a memo is filed. A folder grants no read access of its own.

## Goals

- Let every ACTIVE member of a Space create, rename, move, reorder, and delete that Space's folders.
- Let every user keep personal folders for memos outside any Space, visible and manageable only by that user.
- File a memo in at most one folder whose place matches the memo's place.
- Filter memos by a folder subtree, by several folders, or by "outside any folder".
- Browse folders as a tree in the web sidebar, with a breadcrumb, an editor folder choice, a card badge, and drag and drop.

## Non-goals

- Nested Spaces, or a memo in more than one folder.
- Folder-level permissions, sharing, or audiences.
- Folders on comments: a comment follows its parent memo.
- Deleting a non-empty folder together with its contents.
- Folder data in memo export or in the MCP server; both are deferred.

## Proposed design

### Data model

A new `folder` table holds `id`, `uid`, `creator_id`, `space_id` (NULL for a personal folder), `parent_id` (NULL at the top
level), `path`, `title`, `sort_order`, `created_ts`, and `updated_ts`. `memo.folder_id` is a nullable column. Migration
`26.12/01__add_folder.sql` adds both for SQLite, MySQL, and PostgreSQL, and each driver's `LATEST.sql` matches it.

`path` is a materialized path: the ancestor id chain plus the folder's own id, with leading and trailing slashes, such as
`/3/17/42/`. A descendant's path starts with its ancestor's path, so a subtree is one prefix match. Depth is unlimited by design;
MySQL stores `path` as `VARCHAR(1024)`, which is the practical limit there (on the order of a hundred levels).

Invariants enforced by the store:

- A child folder has the same `space_id` as its parent; a child of a personal folder has the same creator.
- Titles are unique among siblings.
- A folder cannot move into itself or one of its descendants. Moving a folder rewrites the `path` of its whole subtree in one
  transaction. A folder's Space is immutable.
- Only an empty folder, with no child folders and no memos, can be deleted.
- A memo's folder matches the memo's place: a memo in Space S is filed in a folder of S; a memo outside any Space is filed in a
  personal folder of the memo's creator.
- Deleting a Space deletes its folders; deleting a user deletes the user's personal folders.

### API shape

`FolderService` in `proto/api/folder_service.proto` exposes the resource `folders/{folder}`:

- `ListFolders(space)` returns the flat list of a Space's folders, or the caller's personal folders when `space` is unset, ordered
  by parent, sort order, then title. Clients build the tree from `parent`.
- `CreateFolder` places a folder with `space` and `parent`.
- `UpdateFolder` supports the mask paths `title`, `parent` (empty moves the folder to the top level), and `sort_order`.
- `DeleteFolder` fails with `FAILED_PRECONDITION` while the folder holds folders or memos.

A duplicate sibling title, an invalid parent, a parent in another place, or a move into the folder's own subtree fails with
`INVALID_ARGUMENT`. A folder the caller cannot manage reads as `NOT_FOUND`.

`Memo.folder` carries the memo's folder name. `CreateMemo` and `UpdateMemo` (mask path `folder`; an empty value clears it) place
a memo. A folder that does not match the memo's place fails with `INVALID_ARGUMENT`.

### Access

- `FolderService` is for ACTIVE Space members only, for both listing and managing a Space's folders. Personal folders are listed
  and managed only by their creator. Instance admins have no folder privilege in `FolderService`.
- Placement follows Space placement: the memo author may file the memo in a folder they can see. An instance admin may place a
  memo in any existing folder that matches the memo's place, as with Space placement.
- `Memo.folder` is output only when the viewer can see the folder: for a Space folder, an ACTIVE member of that Space or an
  instance admin; for a personal folder, its creator. Others, including a Space memo's author who left the Space, see the memo
  without `folder`.
- Comments cannot be filed: `CreateMemo` or `UpdateMemo` with a folder on a comment fails with `INVALID_ARGUMENT`; clearing is
  always allowed.

### Changing a memo's Space

When an update changes a memo's Space (or removes it from one) and does not set `folder` in the same request, the folder is
cleared. Only an actual Space change clears it; resending the same Space keeps the folder. A request may move a memo and file it
in a folder of the new place at once.

The Multi-Spaces lifecycle exception, which lets an author who is no longer a member move a memo out of a Space, covers
lifecycle fields only. `folder` is not a lifecycle field, so a request whose mask includes `folder` does not get the exception;
such an author moves the memo out first and files it in a personal folder in a second request.

### Filtering

The memo filter adds a nullable `folder` field:

- `folder == "folders/x"` matches memos in that folder and all its descendants, rendered as a subquery over `folder.path`.
- `folder in ["folders/x", ...]` ORs subtrees and accepts at most 50 names.
- `folder == null` selects memos outside any folder. `!=` against a value is rejected; use `!(folder == "folders/x")`.

Every folder named in a `ListMemos` filter is checked against the caller's visibility first; a folder the caller cannot see fails
with `NOT_FOUND` instead of leaking which memos it holds. See `filter/README.md`.

### UI shape

- The sidebar shows the current place's folder tree (a Space's folders inside a Space, personal folders on Home) with create,
  rename, delete, and move dialogs. Deleting a non-empty folder tells the user to empty it first.
- Selecting a folder filters the timeline to its subtree, and a breadcrumb above the list leads back level by level.
- In the editor, the ＋ menu has "Move to folder", and the chosen folder shows in the metadata row. A new memo written while a
  folder filter is active defaults to that folder. Changing the memo's Space in the editor clears the folder.
- A memo card shows a folder badge that opens the folder in the memo's place, and the action menu has "Move to folder". The badge
  is hidden when the folder cannot be resolved.
- Drag and drop: sidebar folders can be dragged inside another folder, before or after a sibling, or to a top-level drop zone. A
  memo card's time link is the drag handle for filing a memo into a sidebar folder. Reordering may renumber siblings with one
  `UpdateFolder` call each; this is not atomic, so a failure part-way leaves a partial order that another drag fixes.

## Alternatives considered

- **Nested Spaces.** Rejected: Spaces carry membership and audience, and nesting them would mix organization with access control.
- **Tags as folders.** Tags already allow many-to-many grouping; folders add a single, ordered, hierarchical place per memo.
- **Adjacency list with recursive queries.** A materialized path keeps subtree filters a single prefix match across all three
  drivers.

## Deferred design

- Folder data in memo export and in the MCP catalog.
- A depth check in the service for MySQL's `path` length.
- Atomic batch reordering of siblings.
