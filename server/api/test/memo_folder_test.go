package test

import (
	"context"
	"testing"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/fieldmaskpb"

	apipb "github.com/usememos/memos/proto/gen/api"
	storepb "github.com/usememos/memos/proto/gen/store"
	"github.com/usememos/memos/store"
)

type memoFolderFixture struct {
	ts                  *TestService
	ownerCtx, otherCtx  context.Context
	adminCtx            context.Context
	spaceName           string
	otherSpaceName      string
	personalFolder      *apipb.Folder
	otherPersonalFolder *apipb.Folder
	spaceFolder         *apipb.Folder
	otherSpaceFolder    *apipb.Folder
}

func newMemoFolderFixture(t *testing.T) *memoFolderFixture {
	t.Helper()
	ctx := context.Background()
	ts := NewTestService(t)
	t.Cleanup(ts.Cleanup)
	owner, err := ts.CreateRegularUser(ctx, "folder-owner")
	require.NoError(t, err)
	other, err := ts.CreateRegularUser(ctx, "folder-other")
	require.NoError(t, err)
	admin, err := ts.CreateHostUser(ctx, "folder-admin")
	require.NoError(t, err)
	space, err := ts.Store.CreateSpace(ctx, &store.Space{UID: "folder-space", Title: "Space"}, owner.ID)
	require.NoError(t, err)
	otherSpace, err := ts.Store.CreateSpace(ctx, &store.Space{UID: "folder-other-space", Title: "Other"}, owner.ID)
	require.NoError(t, err)
	_, err = ts.InviteAndAcceptSpaceMember(ctx, &store.SpaceMember{SpaceID: space.ID, UserID: other.ID, Role: store.SpaceMemberRoleUser}, owner.ID)
	require.NoError(t, err)

	f := &memoFolderFixture{
		ts:             ts,
		ownerCtx:       ts.CreateUserContext(ctx, owner.ID),
		otherCtx:       ts.CreateUserContext(ctx, other.ID),
		adminCtx:       ts.CreateUserContext(ctx, admin.ID),
		spaceName:      "spaces/" + space.UID,
		otherSpaceName: "spaces/" + otherSpace.UID,
	}
	f.personalFolder = f.createFolder(t, f.ownerCtx, "Mine", nil, nil)
	f.otherPersonalFolder = f.createFolder(t, f.otherCtx, "Theirs", nil, nil)
	f.spaceFolder = f.createFolder(t, f.ownerCtx, "Shared", &f.spaceName, nil)
	f.otherSpaceFolder = f.createFolder(t, f.ownerCtx, "Elsewhere", &f.otherSpaceName, nil)
	return f
}

func (f *memoFolderFixture) createFolder(t *testing.T, ctx context.Context, title string, space, parent *string) *apipb.Folder {
	t.Helper()
	folder, err := f.ts.Service.CreateFolder(ctx, &apipb.CreateFolderRequest{Folder: &apipb.Folder{Title: title, Space: space, Parent: parent}})
	require.NoError(t, err)
	return folder
}

func (f *memoFolderFixture) createMemo(t *testing.T, ctx context.Context, memo *apipb.Memo) *apipb.Memo {
	t.Helper()
	created, err := f.ts.Service.CreateMemo(ctx, &apipb.CreateMemoRequest{Memo: memo})
	require.NoError(t, err)
	return created
}

func TestMemoFolderCreate(t *testing.T) {
	f := newMemoFolderFixture(t)

	memo := f.createMemo(t, f.ownerCtx, &apipb.Memo{Content: "personal", Folder: new(f.personalFolder.Name)})
	require.Equal(t, f.personalFolder.Name, memo.GetFolder())

	_, err := f.ts.Service.CreateMemo(f.ownerCtx, &apipb.CreateMemoRequest{Memo: &apipb.Memo{
		Content: "someone else's folder", Folder: new(f.otherPersonalFolder.Name),
	}})
	require.Equal(t, codes.NotFound, status.Code(err), "a folder the caller cannot see is reported as missing")

	_, err = f.ts.Service.CreateMemo(f.ownerCtx, &apipb.CreateMemoRequest{Memo: &apipb.Memo{
		Content: "bad name", Folder: new("not-a-folder"),
	}})
	require.Equal(t, codes.InvalidArgument, status.Code(err))

	spaceMemo := f.createMemo(t, f.otherCtx, &apipb.Memo{
		Content: "space", Space: new(f.spaceName), Visibility: apipb.Visibility_SPACE, Folder: new(f.spaceFolder.Name),
	})
	require.Equal(t, f.spaceFolder.Name, spaceMemo.GetFolder())

	_, err = f.ts.Service.CreateMemo(f.ownerCtx, &apipb.CreateMemoRequest{Memo: &apipb.Memo{
		Content: "mismatch", Space: new(f.spaceName), Visibility: apipb.Visibility_SPACE, Folder: new(f.otherSpaceFolder.Name),
	}})
	require.Equal(t, codes.InvalidArgument, status.Code(err), "the folder must belong to the memo's space")

	_, err = f.ts.Service.CreateMemo(f.ownerCtx, &apipb.CreateMemoRequest{Memo: &apipb.Memo{
		Content: "space folder without space", Folder: new(f.spaceFolder.Name),
	}})
	require.Equal(t, codes.InvalidArgument, status.Code(err))

	_, err = f.ts.Service.CreateMemo(f.ownerCtx, &apipb.CreateMemoRequest{Memo: &apipb.Memo{
		Content: "comment", Parent: new(memo.Name), Folder: new(f.personalFolder.Name),
	}})
	require.Equal(t, codes.InvalidArgument, status.Code(err), "comments are not placed in folders")
}

func TestMemoFolderUpdate(t *testing.T) {
	f := newMemoFolderFixture(t)
	memo := f.createMemo(t, f.ownerCtx, &apipb.Memo{Content: "movable"})
	require.Nil(t, memo.Folder)

	updated, err := f.ts.Service.UpdateMemo(f.ownerCtx, &apipb.UpdateMemoRequest{
		Memo:       &apipb.Memo{Name: memo.Name, Folder: new(f.personalFolder.Name)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"folder"}},
	})
	require.NoError(t, err)
	require.Equal(t, f.personalFolder.Name, updated.GetFolder())

	_, err = f.ts.Service.UpdateMemo(f.ownerCtx, &apipb.UpdateMemoRequest{
		Memo:       &apipb.Memo{Name: memo.Name, Folder: new(f.spaceFolder.Name)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"folder"}},
	})
	require.Equal(t, codes.InvalidArgument, status.Code(err))

	_, err = f.ts.Service.UpdateMemo(f.ownerCtx, &apipb.UpdateMemoRequest{
		Memo:       &apipb.Memo{Name: memo.Name, Folder: new(f.otherPersonalFolder.Name)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"folder"}},
	})
	require.Equal(t, codes.NotFound, status.Code(err))

	cleared, err := f.ts.Service.UpdateMemo(f.ownerCtx, &apipb.UpdateMemoRequest{
		Memo:       &apipb.Memo{Name: memo.Name},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"folder"}},
	})
	require.NoError(t, err)
	require.Nil(t, cleared.Folder)

	_, err = f.ts.Service.UpdateMemo(f.ownerCtx, &apipb.UpdateMemoRequest{
		Memo:       &apipb.Memo{Name: memo.Name, Folder: new(f.personalFolder.Name)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"folder"}},
	})
	require.NoError(t, err)
	moved, err := f.ts.Service.UpdateMemo(f.ownerCtx, &apipb.UpdateMemoRequest{
		Memo:       &apipb.Memo{Name: memo.Name, Space: new(f.spaceName)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"space"}},
	})
	require.NoError(t, err)
	require.Equal(t, f.spaceName, moved.GetSpace())
	require.Nil(t, moved.Folder, "changing the space without naming a folder clears it")

	movedWithFolder, err := f.ts.Service.UpdateMemo(f.ownerCtx, &apipb.UpdateMemoRequest{
		Memo:       &apipb.Memo{Name: memo.Name, Space: new(f.otherSpaceName), Folder: new(f.otherSpaceFolder.Name)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"space", "folder"}},
	})
	require.NoError(t, err)
	require.Equal(t, f.otherSpaceName, movedWithFolder.GetSpace())
	require.Equal(t, f.otherSpaceFolder.Name, movedWithFolder.GetFolder())

	_, err = f.ts.Service.UpdateMemo(f.ownerCtx, &apipb.UpdateMemoRequest{
		Memo:       &apipb.Memo{Name: memo.Name, Space: new(f.spaceName), Folder: new(f.otherSpaceFolder.Name)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"space", "folder"}},
	})
	require.Equal(t, codes.InvalidArgument, status.Code(err), "the folder is validated against the new space")

	adminPlaced, err := f.ts.Service.UpdateMemo(f.adminCtx, &apipb.UpdateMemoRequest{
		Memo:       &apipb.Memo{Name: memo.Name, Space: new(f.spaceName), Folder: new(f.spaceFolder.Name)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"space", "folder"}},
	})
	require.NoError(t, err, "an instance administrator may place a memo in any existing folder")
	require.Equal(t, f.spaceFolder.Name, adminPlaced.GetFolder())
}

func TestMemoFolderOutputVisibility(t *testing.T) {
	f := newMemoFolderFixture(t)
	memo := f.createMemo(t, f.ownerCtx, &apipb.Memo{
		Content: "public in a personal folder", Visibility: apipb.Visibility_PUBLIC, Folder: new(f.personalFolder.Name),
	})

	ownerView, err := f.ts.Service.GetMemo(f.ownerCtx, &apipb.GetMemoRequest{Name: memo.Name})
	require.NoError(t, err)
	require.Equal(t, f.personalFolder.Name, ownerView.GetFolder())

	otherView, err := f.ts.Service.GetMemo(f.otherCtx, &apipb.GetMemoRequest{Name: memo.Name})
	require.NoError(t, err)
	require.Nil(t, otherView.Folder, "another user cannot see a personal folder")

	listed, err := f.ts.Service.ListMemos(f.otherCtx, &apipb.ListMemosRequest{})
	require.NoError(t, err)
	require.Len(t, listed.Memos, 1)
	require.Nil(t, listed.Memos[0].Folder)

	ownerList, err := f.ts.Service.ListMemos(f.ownerCtx, &apipb.ListMemosRequest{})
	require.NoError(t, err)
	require.Len(t, ownerList.Memos, 1)
	require.Equal(t, f.personalFolder.Name, ownerList.Memos[0].GetFolder())
}

func TestMemoFolderSpaceFolderVisibility(t *testing.T) {
	f := newMemoFolderFixture(t)
	ctx := context.Background()
	require.NoError(t, f.ts.SetInstanceAccessMode(ctx, storepb.InstanceAccessMode_INSTANCE_ACCESS_MODE_PUBLIC))
	outsider, err := f.ts.CreateRegularUser(ctx, "folder-outsider")
	require.NoError(t, err)
	outsiderCtx := f.ts.CreateUserContext(ctx, outsider.ID)
	memo := f.createMemo(t, f.ownerCtx, &apipb.Memo{
		Content: "public in a space folder", Space: new(f.spaceName), Visibility: apipb.Visibility_PUBLIC, Folder: new(f.spaceFolder.Name),
	})
	require.Equal(t, f.spaceFolder.Name, memo.GetFolder())

	outsiderView, err := f.ts.Service.GetMemo(outsiderCtx, &apipb.GetMemoRequest{Name: memo.Name})
	require.NoError(t, err)
	require.Nil(t, outsiderView.Folder, "a non-member cannot see a space folder")

	anonymousView, err := f.ts.Service.GetMemo(ctx, &apipb.GetMemoRequest{Name: memo.Name})
	require.NoError(t, err)
	require.Nil(t, anonymousView.Folder, "an anonymous reader cannot see a space folder")

	adminView, err := f.ts.Service.GetMemo(f.adminCtx, &apipb.GetMemoRequest{Name: memo.Name})
	require.NoError(t, err)
	require.Equal(t, f.spaceFolder.Name, adminView.GetFolder(), "an instance administrator sees space folders")
}

func TestMemoFolderAdminPlacesInAuthorPersonalFolder(t *testing.T) {
	f := newMemoFolderFixture(t)
	memo := f.createMemo(t, f.ownerCtx, &apipb.Memo{Content: "admin moves this"})

	placed, err := f.ts.Service.UpdateMemo(f.adminCtx, &apipb.UpdateMemoRequest{
		Memo:       &apipb.Memo{Name: memo.Name, Folder: new(f.personalFolder.Name)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"folder"}},
	})
	require.NoError(t, err, "an instance administrator may place a memo in its author's personal folder")
	require.Nil(t, placed.Folder, "the administrator cannot see the author's personal folder")

	ownerView, err := f.ts.Service.GetMemo(f.ownerCtx, &apipb.GetMemoRequest{Name: memo.Name})
	require.NoError(t, err)
	require.Equal(t, f.personalFolder.Name, ownerView.GetFolder())
}

func TestMemoFolderListSubtree(t *testing.T) {
	f := newMemoFolderFixture(t)
	child := f.createFolder(t, f.ownerCtx, "Child", nil, new(f.personalFolder.Name))
	grandchild := f.createFolder(t, f.ownerCtx, "Grandchild", nil, new(child.Name))
	sibling := f.createFolder(t, f.ownerCtx, "Sibling", nil, nil)

	inRoot := f.createMemo(t, f.ownerCtx, &apipb.Memo{Content: "root", Folder: new(f.personalFolder.Name)})
	inGrandchild := f.createMemo(t, f.ownerCtx, &apipb.Memo{Content: "grandchild", Folder: new(grandchild.Name)})
	f.createMemo(t, f.ownerCtx, &apipb.Memo{Content: "sibling", Folder: new(sibling.Name)})
	f.createMemo(t, f.ownerCtx, &apipb.Memo{Content: "loose"})

	response, err := f.ts.Service.ListMemos(f.ownerCtx, &apipb.ListMemosRequest{Filter: `folder == "` + f.personalFolder.Name + `"`})
	require.NoError(t, err)
	names := make([]string, 0, len(response.Memos))
	for _, memo := range response.Memos {
		names = append(names, memo.Name)
	}
	require.ElementsMatch(t, []string{inRoot.Name, inGrandchild.Name}, names)
	for _, memo := range response.Memos {
		require.NotEmpty(t, memo.GetFolder())
	}
}
