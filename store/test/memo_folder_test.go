package test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/usememos/memos/store"
)

func getMemoForFolderTest(ctx context.Context, t *testing.T, ts *store.Store, id int32) *store.Memo {
	t.Helper()
	memo, err := ts.GetMemo(ctx, &store.FindMemo{ID: &id})
	require.NoError(t, err)
	require.NotNil(t, memo)
	return memo
}

func TestMemoFolderCreate(t *testing.T) {
	ctx := context.Background()
	ts := NewTestingStore(ctx, t)
	defer ts.Close()

	owner, err := ts.CreateUser(ctx, &store.User{Username: "memo-folder-owner", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	member, err := ts.CreateUser(ctx, &store.User{Username: "memo-folder-member", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	other, err := ts.CreateUser(ctx, &store.User{Username: "memo-folder-other", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	space, err := ts.CreateSpace(ctx, &store.Space{UID: "memo-folder-space", Title: "S"}, owner.ID)
	require.NoError(t, err)
	otherSpace, err := ts.CreateSpace(ctx, &store.Space{UID: "memo-folder-other-space", Title: "T"}, owner.ID)
	require.NoError(t, err)
	_, err = createSpaceMemberForTest(ctx, ts, &store.SpaceMember{SpaceID: space.ID, UserID: member.ID, Role: store.SpaceMemberRoleUser}, owner.ID)
	require.NoError(t, err)

	personal := createFolderForTest(ctx, t, ts, "memo-folder-personal", owner.ID, nil, nil, "Personal")
	otherPersonal := createFolderForTest(ctx, t, ts, "memo-folder-other-personal", other.ID, nil, nil, "Other Personal")
	spaceFolder := createFolderForTest(ctx, t, ts, "memo-folder-space-folder", owner.ID, &space.ID, nil, "Space Folder")
	otherSpaceFolder := createFolderForTest(ctx, t, ts, "memo-folder-other-space-folder", owner.ID, &otherSpace.ID, nil, "Other Space Folder")

	memo, err := ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-personal-memo", CreatorID: owner.ID, Content: "personal", Visibility: store.Private, FolderID: &personal.ID})
	require.NoError(t, err)
	require.Equal(t, personal.ID, *getMemoForFolderTest(ctx, t, ts, memo.ID).FolderID)

	_, err = ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-foreign-personal", CreatorID: owner.ID, Content: "x", Visibility: store.Private, FolderID: &otherPersonal.ID})
	require.ErrorIs(t, err, store.ErrMemoFolderInvalid)
	_, err = ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-personal-in-space", CreatorID: owner.ID, Content: "x", Visibility: store.Private, FolderID: &spaceFolder.ID})
	require.ErrorIs(t, err, store.ErrMemoFolderInvalid)
	_, err = ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-cross-space", CreatorID: owner.ID, Content: "x", Visibility: store.Private, SpaceID: &space.ID, FolderID: &otherSpaceFolder.ID})
	require.ErrorIs(t, err, store.ErrMemoFolderInvalid)
	missing := int32(999999)
	_, err = ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-missing", CreatorID: owner.ID, Content: "x", Visibility: store.Private, FolderID: &missing})
	require.ErrorIs(t, err, store.ErrMemoFolderInvalid)

	spaceMemo, err := ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-space-memo", CreatorID: member.ID, Content: "space", Visibility: store.Private, SpaceID: &space.ID, FolderID: &spaceFolder.ID})
	require.NoError(t, err, "a member may place a memo in a folder another member created")
	require.Equal(t, spaceFolder.ID, *getMemoForFolderTest(ctx, t, ts, spaceMemo.ID).FolderID)

	require.ErrorIs(t, ts.DeleteFolder(ctx, &store.DeleteFolder{ID: spaceFolder.ID}), store.ErrFolderNotEmpty)
}

func TestMemoFolderUpdate(t *testing.T) {
	ctx := context.Background()
	ts := NewTestingStore(ctx, t)
	defer ts.Close()

	owner, err := ts.CreateUser(ctx, &store.User{Username: "memo-folder-update-owner", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	space, err := ts.CreateSpace(ctx, &store.Space{UID: "memo-folder-update-space", Title: "S"}, owner.ID)
	require.NoError(t, err)
	otherSpace, err := ts.CreateSpace(ctx, &store.Space{UID: "memo-folder-update-other", Title: "T"}, owner.ID)
	require.NoError(t, err)

	personalA := createFolderForTest(ctx, t, ts, "memo-folder-update-a", owner.ID, nil, nil, "A")
	personalB := createFolderForTest(ctx, t, ts, "memo-folder-update-b", owner.ID, nil, nil, "B")
	spaceFolder := createFolderForTest(ctx, t, ts, "memo-folder-update-space-folder", owner.ID, &space.ID, nil, "Space Folder")
	otherSpaceFolder := createFolderForTest(ctx, t, ts, "memo-folder-update-other-folder", owner.ID, &otherSpace.ID, nil, "Other Folder")
	policy := memoWritePolicy(owner.ID, false)

	t.Run("set and clear", func(t *testing.T) {
		memo, err := ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-update-set", CreatorID: owner.ID, Content: "x", Visibility: store.Private, FolderID: &personalA.ID})
		require.NoError(t, err)
		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, FolderID: &personalB.ID, Policy: policy}))
		require.Equal(t, personalB.ID, *getMemoForFolderTest(ctx, t, ts, memo.ID).FolderID)

		err = ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, FolderID: &spaceFolder.ID, Policy: policy})
		require.ErrorIs(t, err, store.ErrMemoFolderInvalid)
		err = ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, FolderID: &spaceFolder.ID})
		require.ErrorIs(t, err, store.ErrMemoFolderInvalid, "trusted updates validate the folder too")

		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, ClearFolder: true, Policy: policy}))
		require.Nil(t, getMemoForFolderTest(ctx, t, ts, memo.ID).FolderID)

		err = ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, FolderID: &personalA.ID, ClearFolder: true, Policy: policy})
		require.Error(t, err)
	})

	t.Run("space change clears folder", func(t *testing.T) {
		memo, err := ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-update-move", CreatorID: owner.ID, Content: "x", Visibility: store.Private, SpaceID: &space.ID, FolderID: &spaceFolder.ID})
		require.NoError(t, err)

		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, SpaceID: &space.ID, Policy: policy}))
		require.Equal(t, spaceFolder.ID, *getMemoForFolderTest(ctx, t, ts, memo.ID).FolderID, "an unchanged space keeps the folder")

		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, SpaceID: &otherSpace.ID, Policy: policy}))
		moved := getMemoForFolderTest(ctx, t, ts, memo.ID)
		require.Equal(t, otherSpace.ID, *moved.SpaceID)
		require.Nil(t, moved.FolderID)

		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, SpaceID: &space.ID, FolderID: &spaceFolder.ID, Policy: policy}))
		moved = getMemoForFolderTest(ctx, t, ts, memo.ID)
		require.Equal(t, space.ID, *moved.SpaceID)
		require.Equal(t, spaceFolder.ID, *moved.FolderID)

		err = ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, SpaceID: &otherSpace.ID, FolderID: &spaceFolder.ID, Policy: policy})
		require.ErrorIs(t, err, store.ErrMemoFolderInvalid, "the folder must belong to the target space")
		err = ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, FolderID: &otherSpaceFolder.ID, Policy: policy})
		require.ErrorIs(t, err, store.ErrMemoFolderInvalid)

		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, ClearSpace: true, Policy: policy}))
		withdrawn := getMemoForFolderTest(ctx, t, ts, memo.ID)
		require.Nil(t, withdrawn.SpaceID)
		require.Nil(t, withdrawn.FolderID)

		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, SpaceID: &space.ID, FolderID: &spaceFolder.ID, Policy: policy}))
		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, ClearSpace: true, FolderID: &personalA.ID, Policy: policy}))
		withdrawn = getMemoForFolderTest(ctx, t, ts, memo.ID)
		require.Nil(t, withdrawn.SpaceID)
		require.Equal(t, personalA.ID, *withdrawn.FolderID)
	})

	t.Run("trusted space change clears folder", func(t *testing.T) {
		memo, err := ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-update-trusted", CreatorID: owner.ID, Content: "x", Visibility: store.Private, SpaceID: &space.ID, FolderID: &spaceFolder.ID})
		require.NoError(t, err)

		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, SpaceID: &space.ID}))
		require.Equal(t, spaceFolder.ID, *getMemoForFolderTest(ctx, t, ts, memo.ID).FolderID)
		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, SpaceID: &otherSpace.ID}))
		moved := getMemoForFolderTest(ctx, t, ts, memo.ID)
		require.Equal(t, otherSpace.ID, *moved.SpaceID)
		require.Nil(t, moved.FolderID)
	})

	t.Run("personal memo moved into a space", func(t *testing.T) {
		memo, err := ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-update-into-space", CreatorID: owner.ID, Content: "x", Visibility: store.Private, FolderID: &personalA.ID})
		require.NoError(t, err)

		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, ClearSpace: true, Policy: policy}))
		require.Equal(t, personalA.ID, *getMemoForFolderTest(ctx, t, ts, memo.ID).FolderID, "staying outside any space keeps the folder")
		require.NoError(t, ts.UpdateMemo(ctx, &store.UpdateMemo{ID: memo.ID, SpaceID: &space.ID, Policy: policy}))
		moved := getMemoForFolderTest(ctx, t, ts, memo.ID)
		require.Equal(t, space.ID, *moved.SpaceID)
		require.Nil(t, moved.FolderID)
	})

	t.Run("mutation without policy", func(t *testing.T) {
		memo, err := ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-update-mutation", CreatorID: owner.ID, Content: "x", Visibility: store.Private})
		require.NoError(t, err)
		mutate := func(update *store.UpdateMemo) error {
			update.ID = memo.ID
			return ts.ApplyMemoMutation(ctx, &store.MemoMutation{
				MemoID:              memo.ID,
				MemoCreatorID:       owner.ID,
				ExpectedMemoContent: memo.Content,
				MemoUpdate:          update,
			})
		}

		require.NoError(t, mutate(&store.UpdateMemo{FolderID: &personalB.ID}))
		require.Equal(t, personalB.ID, *getMemoForFolderTest(ctx, t, ts, memo.ID).FolderID)
		require.ErrorIs(t, mutate(&store.UpdateMemo{FolderID: &spaceFolder.ID}), store.ErrMemoFolderInvalid)
		require.Error(t, mutate(&store.UpdateMemo{FolderID: &personalA.ID, ClearFolder: true}))
		require.Equal(t, personalB.ID, *getMemoForFolderTest(ctx, t, ts, memo.ID).FolderID)
		require.NoError(t, mutate(&store.UpdateMemo{SpaceID: &space.ID, FolderID: &spaceFolder.ID}))
		moved := getMemoForFolderTest(ctx, t, ts, memo.ID)
		require.Equal(t, space.ID, *moved.SpaceID)
		require.Equal(t, spaceFolder.ID, *moved.FolderID)
	})
}

func TestMemoFolderCascade(t *testing.T) {
	ctx := context.Background()
	ts := NewTestingStore(ctx, t)
	defer ts.Close()

	owner, err := ts.CreateUser(ctx, &store.User{Username: "memo-folder-cascade-owner", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	leaver, err := ts.CreateUser(ctx, &store.User{Username: "memo-folder-cascade-leaver", Role: store.RoleUser, PasswordHash: "hash"})
	require.NoError(t, err)
	space, err := ts.CreateSpace(ctx, &store.Space{UID: "memo-folder-cascade-space", Title: "S"}, owner.ID)
	require.NoError(t, err)
	keptSpace, err := ts.CreateSpace(ctx, &store.Space{UID: "memo-folder-cascade-kept", Title: "K"}, owner.ID)
	require.NoError(t, err)
	_, err = createSpaceMemberForTest(ctx, ts, &store.SpaceMember{SpaceID: keptSpace.ID, UserID: leaver.ID, Role: store.SpaceMemberRoleUser}, owner.ID)
	require.NoError(t, err)

	root := createFolderForTest(ctx, t, ts, "memo-folder-cascade-root", owner.ID, &space.ID, nil, "Root")
	child := createFolderForTest(ctx, t, ts, "memo-folder-cascade-child", owner.ID, &space.ID, &root.ID, "Child")
	_, err = ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-cascade-memo", CreatorID: owner.ID, Content: "x", Visibility: store.Private, SpaceID: &space.ID, FolderID: &child.ID})
	require.NoError(t, err)

	_, err = ts.DeleteSpace(ctx, &store.DeleteSpace{ID: space.ID, ActorUserID: owner.ID})
	require.NoError(t, err)
	folders, err := ts.ListFolders(ctx, &store.FindFolder{SpaceID: &space.ID})
	require.NoError(t, err)
	require.Empty(t, folders)

	personal := createFolderForTest(ctx, t, ts, "memo-folder-cascade-personal", leaver.ID, nil, nil, "Personal")
	_, err = ts.CreateMemo(ctx, &store.Memo{UID: "memo-folder-cascade-personal-memo", CreatorID: leaver.ID, Content: "x", Visibility: store.Private, FolderID: &personal.ID})
	require.NoError(t, err)
	kept := createFolderForTest(ctx, t, ts, "memo-folder-cascade-kept-folder", leaver.ID, &keptSpace.ID, nil, "Kept")
	require.NoError(t, ts.DeleteSpaceMember(ctx, &store.DeleteSpaceMember{SpaceID: keptSpace.ID, UserID: leaver.ID}, owner.ID))

	_, err = ts.DeleteUser(ctx, &store.DeleteUser{ID: leaver.ID})
	require.NoError(t, err)
	gone, err := ts.GetFolder(ctx, &store.FindFolder{ID: &personal.ID})
	require.NoError(t, err)
	require.Nil(t, gone)
	still, err := ts.GetFolder(ctx, &store.FindFolder{ID: &kept.ID})
	require.NoError(t, err)
	require.NotNil(t, still, "space folders outlive their creator")
}
