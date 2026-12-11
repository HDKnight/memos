package test

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/store"
)

func createFolderForTest(ctx context.Context, t *testing.T, ts *store.Store, uid string, creatorID int32, spaceID, parentID *int32, title string) *store.Folder {
	t.Helper()
	folder, err := ts.CreateFolder(ctx, &store.Folder{UID: uid, CreatorID: creatorID, SpaceID: spaceID, ParentID: parentID, Title: title})
	require.NoError(t, err)
	return folder
}

func setMemoFolderForTest(ctx context.Context, t *testing.T, ts *store.Store, memoID, folderID int32) {
	t.Helper()
	query := "UPDATE memo SET folder_id = ? WHERE id = ?"
	if getDriverFromEnv() == "postgres" {
		query = "UPDATE memo SET folder_id = $1 WHERE id = $2"
	}
	_, err := ts.GetDriver().GetDB().ExecContext(ctx, query, folderID, memoID)
	require.NoError(t, err)
}

func folderTitles(folders []*store.Folder) []string {
	titles := make([]string, 0, len(folders))
	for _, folder := range folders {
		titles = append(titles, folder.Title)
	}
	return titles
}

func TestFolderCreate(t *testing.T) {
	ctx := context.Background()
	ts := NewTestingStore(ctx, t)
	defer ts.Close()

	owner, err := ts.CreateUser(ctx, &store.User{Username: "folder-owner", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	other, err := ts.CreateUser(ctx, &store.User{Username: "folder-other", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	space, err := ts.CreateSpace(ctx, &store.Space{UID: "folder-space", Title: "Folder Space"}, owner.ID)
	require.NoError(t, err)

	t.Run("personal root", func(t *testing.T) {
		root := createFolderForTest(ctx, t, ts, "personal-root", owner.ID, nil, nil, "Root")
		require.Equal(t, fmt.Sprintf("/%d/", root.ID), root.Path)
		require.Nil(t, root.SpaceID)
		require.Nil(t, root.ParentID)
		require.Equal(t, owner.ID, root.CreatorID)
		require.NotZero(t, root.CreatedTs)
		require.NotZero(t, root.UpdatedTs)
	})

	t.Run("child path", func(t *testing.T) {
		parent := createFolderForTest(ctx, t, ts, "space-parent", owner.ID, &space.ID, nil, "Parent")
		child := createFolderForTest(ctx, t, ts, "space-child", other.ID, &space.ID, &parent.ID, "Child")
		require.Equal(t, parent.Path+fmt.Sprintf("%d/", child.ID), child.Path)
		require.Equal(t, parent.ID, *child.ParentID)
		require.Equal(t, space.ID, *child.SpaceID)
	})

	t.Run("invalid parent", func(t *testing.T) {
		spaceRoot := createFolderForTest(ctx, t, ts, "space-root-invalid", owner.ID, &space.ID, nil, "Space Root")
		personalRoot := createFolderForTest(ctx, t, ts, "personal-root-invalid", owner.ID, nil, nil, "Personal Root")

		_, err := ts.CreateFolder(ctx, &store.Folder{UID: "personal-under-space", CreatorID: owner.ID, ParentID: &spaceRoot.ID, Title: "Mismatch"})
		require.ErrorIs(t, err, store.ErrFolderInvalidParent)
		_, err = ts.CreateFolder(ctx, &store.Folder{UID: "space-under-personal", CreatorID: owner.ID, SpaceID: &space.ID, ParentID: &personalRoot.ID, Title: "Mismatch"})
		require.ErrorIs(t, err, store.ErrFolderInvalidParent)
		_, err = ts.CreateFolder(ctx, &store.Folder{UID: "other-under-personal", CreatorID: other.ID, ParentID: &personalRoot.ID, Title: "Mismatch"})
		require.ErrorIs(t, err, store.ErrFolderInvalidParent)
		missing := int32(999999)
		_, err = ts.CreateFolder(ctx, &store.Folder{UID: "missing-parent", CreatorID: owner.ID, ParentID: &missing, Title: "Missing"})
		require.ErrorIs(t, err, store.ErrFolderInvalidParent)
	})

	t.Run("title conflict", func(t *testing.T) {
		parent := createFolderForTest(ctx, t, ts, "conflict-parent", owner.ID, nil, nil, "Conflict Parent")
		createFolderForTest(ctx, t, ts, "conflict-a", owner.ID, nil, &parent.ID, "Same")
		_, err := ts.CreateFolder(ctx, &store.Folder{UID: "conflict-b", CreatorID: owner.ID, ParentID: &parent.ID, Title: "Same"})
		require.ErrorIs(t, err, store.ErrFolderTitleConflict)
		createFolderForTest(ctx, t, ts, "conflict-case", owner.ID, nil, &parent.ID, "same")

		otherParent := createFolderForTest(ctx, t, ts, "conflict-other-parent", owner.ID, nil, nil, "Conflict Other Parent")
		createFolderForTest(ctx, t, ts, "conflict-c", owner.ID, nil, &otherParent.ID, "Same")

		createFolderForTest(ctx, t, ts, "root-same-personal", owner.ID, nil, nil, "Root Same")
		_, err = ts.CreateFolder(ctx, &store.Folder{UID: "root-same-personal-2", CreatorID: owner.ID, Title: "Root Same"})
		require.ErrorIs(t, err, store.ErrFolderTitleConflict)
		createFolderForTest(ctx, t, ts, "root-same-other-user", other.ID, nil, nil, "Root Same")
		createFolderForTest(ctx, t, ts, "root-same-space", owner.ID, &space.ID, nil, "Root Same")
		_, err = ts.CreateFolder(ctx, &store.Folder{UID: "root-same-space-2", CreatorID: other.ID, SpaceID: &space.ID, Title: "Root Same"})
		require.ErrorIs(t, err, store.ErrFolderTitleConflict)
	})

	t.Run("input validation", func(t *testing.T) {
		_, err := ts.CreateFolder(ctx, &store.Folder{UID: "bad uid!", CreatorID: owner.ID, Title: "Bad"})
		require.Error(t, err)
		_, err = ts.CreateFolder(ctx, &store.Folder{UID: "blank-title", CreatorID: owner.ID, Title: "  "})
		require.Error(t, err)
	})
}

func TestFolderList(t *testing.T) {
	ctx := context.Background()
	ts := NewTestingStore(ctx, t)
	defer ts.Close()

	owner, err := ts.CreateUser(ctx, &store.User{Username: "folder-list-owner", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	other, err := ts.CreateUser(ctx, &store.User{Username: "folder-list-other", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	space, err := ts.CreateSpace(ctx, &store.Space{UID: "folder-list-space", Title: "Folder List Space"}, owner.ID)
	require.NoError(t, err)
	otherSpace, err := ts.CreateSpace(ctx, &store.Space{UID: "folder-list-other-space", Title: "Other Space"}, owner.ID)
	require.NoError(t, err)

	beta := createFolderForTest(ctx, t, ts, "list-beta", owner.ID, &space.ID, nil, "Beta")
	alpha := createFolderForTest(ctx, t, ts, "list-alpha", owner.ID, &space.ID, nil, "Alpha")
	betaChild := createFolderForTest(ctx, t, ts, "list-beta-child", owner.ID, &space.ID, &beta.ID, "Beta Child")
	createFolderForTest(ctx, t, ts, "list-beta-grandchild", owner.ID, &space.ID, &betaChild.ID, "Beta Grandchild")
	createFolderForTest(ctx, t, ts, "list-alpha-child", owner.ID, &space.ID, &alpha.ID, "Alpha Child")
	createFolderForTest(ctx, t, ts, "list-other-space", owner.ID, &otherSpace.ID, nil, "Other Space Folder")
	createFolderForTest(ctx, t, ts, "list-personal", owner.ID, nil, nil, "Personal")
	createFolderForTest(ctx, t, ts, "list-other-personal", other.ID, nil, nil, "Other Personal")

	spaceFolders, err := ts.ListFolders(ctx, &store.FindFolder{SpaceID: &space.ID})
	require.NoError(t, err)
	require.Len(t, spaceFolders, 5)
	require.Equal(t, []string{"Alpha", "Beta"}, folderTitles(spaceFolders[:2]), "root folders come first ordered by title")
	for _, folder := range spaceFolders {
		require.Equal(t, space.ID, *folder.SpaceID)
	}

	personal, err := ts.ListFolders(ctx, &store.FindFolder{Personal: true, CreatorID: &owner.ID})
	require.NoError(t, err)
	require.Equal(t, []string{"Personal"}, folderTitles(personal))
	_, err = ts.ListFolders(ctx, &store.FindFolder{Personal: true})
	require.Error(t, err, "personal listing must name its creator")
	_, err = ts.GetFolder(ctx, &store.FindFolder{Personal: true})
	require.Error(t, err)

	subtree, err := ts.ListFolders(ctx, &store.FindFolder{PathPrefix: &beta.Path})
	require.NoError(t, err)
	require.ElementsMatch(t, []string{"Beta", "Beta Child", "Beta Grandchild"}, folderTitles(subtree))
	require.Equal(t, "Beta", subtree[0].Title)

	got, err := ts.GetFolder(ctx, &store.FindFolder{UID: &alpha.UID})
	require.NoError(t, err)
	require.Equal(t, alpha, got)
	missing := "missing-folder"
	got, err = ts.GetFolder(ctx, &store.FindFolder{UID: &missing})
	require.NoError(t, err)
	require.Nil(t, got)

	byIDs, err := ts.ListFolders(ctx, &store.FindFolder{IDList: []int32{alpha.ID, beta.ID}})
	require.NoError(t, err)
	require.Equal(t, []string{"Alpha", "Beta"}, folderTitles(byIDs))
}

func TestFolderUpdate(t *testing.T) {
	ctx := context.Background()
	ts := NewTestingStore(ctx, t)
	defer ts.Close()

	owner, err := ts.CreateUser(ctx, &store.User{Username: "folder-update-owner", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	space, err := ts.CreateSpace(ctx, &store.Space{UID: "folder-update-space", Title: "Folder Update Space"}, owner.ID)
	require.NoError(t, err)

	t.Run("rename", func(t *testing.T) {
		parent := createFolderForTest(ctx, t, ts, "rename-parent", owner.ID, nil, nil, "Rename Parent")
		folder := createFolderForTest(ctx, t, ts, "rename-folder", owner.ID, nil, &parent.ID, "Old")
		createFolderForTest(ctx, t, ts, "rename-sibling", owner.ID, nil, &parent.ID, "Sibling")

		title := "New"
		updated, err := ts.UpdateFolder(ctx, &store.UpdateFolder{ID: folder.ID, Title: &title})
		require.NoError(t, err)
		require.Equal(t, "New", updated.Title)
		require.Equal(t, folder.Path, updated.Path)

		same := "New"
		_, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: folder.ID, Title: &same})
		require.NoError(t, err, "renaming to its own title is not a conflict")

		sibling := "Sibling"
		_, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: folder.ID, Title: &sibling})
		require.ErrorIs(t, err, store.ErrFolderTitleConflict)

		order := int32(5)
		updated, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: folder.ID, SortOrder: &order})
		require.NoError(t, err)
		require.Equal(t, int32(5), updated.SortOrder)
	})

	t.Run("move", func(t *testing.T) {
		a := createFolderForTest(ctx, t, ts, "move-a", owner.ID, nil, nil, "A")
		b := createFolderForTest(ctx, t, ts, "move-b", owner.ID, nil, &a.ID, "B")
		c := createFolderForTest(ctx, t, ts, "move-c", owner.ID, nil, &b.ID, "C")
		cChild := createFolderForTest(ctx, t, ts, "move-c-child", owner.ID, nil, &c.ID, "C Child")
		d := createFolderForTest(ctx, t, ts, "move-d", owner.ID, nil, nil, "D")

		moved, err := ts.UpdateFolder(ctx, &store.UpdateFolder{ID: c.ID, ParentID: &d.ID})
		require.NoError(t, err)
		require.Equal(t, d.ID, *moved.ParentID)
		require.Equal(t, d.Path+fmt.Sprintf("%d/", c.ID), moved.Path)
		subtree, err := ts.ListFolders(ctx, &store.FindFolder{PathPrefix: &moved.Path})
		require.NoError(t, err)
		require.Len(t, subtree, 2)
		for _, folder := range subtree {
			require.True(t, strings.HasPrefix(folder.Path, d.Path), "path %s must start with %s", folder.Path, d.Path)
		}
		movedChild, err := ts.GetFolder(ctx, &store.FindFolder{ID: &cChild.ID})
		require.NoError(t, err)
		require.Equal(t, moved.Path+fmt.Sprintf("%d/", cChild.ID), movedChild.Path)
		stillB, err := ts.GetFolder(ctx, &store.FindFolder{ID: &b.ID})
		require.NoError(t, err)
		require.Equal(t, b.Path, stillB.Path)

		root, err := ts.UpdateFolder(ctx, &store.UpdateFolder{ID: c.ID, MoveToRoot: true})
		require.NoError(t, err)
		require.Nil(t, root.ParentID)
		require.Equal(t, fmt.Sprintf("/%d/", c.ID), root.Path)
		movedChild, err = ts.GetFolder(ctx, &store.FindFolder{ID: &cChild.ID})
		require.NoError(t, err)
		require.Equal(t, root.Path+fmt.Sprintf("%d/", cChild.ID), movedChild.Path)

		_, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: a.ID, ParentID: &b.ID})
		require.ErrorIs(t, err, store.ErrFolderInvalidParent, "cannot move under a descendant")
		_, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: a.ID, ParentID: &a.ID})
		require.ErrorIs(t, err, store.ErrFolderInvalidParent, "cannot move under itself")
		missing := int32(999999)
		_, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: a.ID, ParentID: &missing})
		require.ErrorIs(t, err, store.ErrFolderInvalidParent)

		spaceFolder := createFolderForTest(ctx, t, ts, "move-space-folder", owner.ID, &space.ID, nil, "Space Folder")
		_, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: a.ID, ParentID: &spaceFolder.ID})
		require.ErrorIs(t, err, store.ErrFolderInvalidParent, "cannot move across spaces")

		createFolderForTest(ctx, t, ts, "move-d-dup", owner.ID, nil, &d.ID, "B")
		_, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: b.ID, ParentID: &d.ID})
		require.ErrorIs(t, err, store.ErrFolderTitleConflict)
		createFolderForTest(ctx, t, ts, "move-root-dup", owner.ID, nil, nil, "C Child")
		_, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: cChild.ID, MoveToRoot: true})
		require.ErrorIs(t, err, store.ErrFolderTitleConflict)
	})

	t.Run("input validation", func(t *testing.T) {
		folder := createFolderForTest(ctx, t, ts, "update-validation", owner.ID, nil, nil, "Validation")
		_, err := ts.UpdateFolder(ctx, &store.UpdateFolder{ID: folder.ID})
		require.Error(t, err)
		_, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: folder.ID, ParentID: &folder.ID, MoveToRoot: true})
		require.Error(t, err)
		blank := " "
		_, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: folder.ID, Title: &blank})
		require.Error(t, err)
		title := "Anything"
		_, err = ts.UpdateFolder(ctx, &store.UpdateFolder{ID: 999999, Title: &title})
		require.ErrorIs(t, err, store.ErrFolderNotFound)
	})
}

func TestFolderDelete(t *testing.T) {
	ctx := context.Background()
	ts := NewTestingStore(ctx, t)
	defer ts.Close()

	owner, err := ts.CreateUser(ctx, &store.User{Username: "folder-delete-owner", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)

	empty := createFolderForTest(ctx, t, ts, "delete-empty", owner.ID, nil, nil, "Empty")
	require.NoError(t, ts.DeleteFolder(ctx, &store.DeleteFolder{ID: empty.ID}))
	got, err := ts.GetFolder(ctx, &store.FindFolder{ID: &empty.ID})
	require.NoError(t, err)
	require.Nil(t, got)

	parent := createFolderForTest(ctx, t, ts, "delete-parent", owner.ID, nil, nil, "Parent")
	child := createFolderForTest(ctx, t, ts, "delete-child", owner.ID, nil, &parent.ID, "Child")
	require.ErrorIs(t, ts.DeleteFolder(ctx, &store.DeleteFolder{ID: parent.ID}), store.ErrFolderNotEmpty)

	memo, err := ts.CreateMemo(ctx, &store.Memo{UID: "folder-delete-memo", CreatorID: owner.ID, Content: "in folder", Visibility: store.Private})
	require.NoError(t, err)
	setMemoFolderForTest(ctx, t, ts, memo.ID, child.ID)
	require.ErrorIs(t, ts.DeleteFolder(ctx, &store.DeleteFolder{ID: child.ID}), store.ErrFolderNotEmpty)

	require.ErrorIs(t, ts.DeleteFolder(ctx, &store.DeleteFolder{ID: 999999}), store.ErrFolderNotFound)
}
