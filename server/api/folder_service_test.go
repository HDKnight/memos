package api

import (
	"context"
	"fmt"
	"testing"

	"github.com/stretchr/testify/require"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/proto"
	"google.golang.org/protobuf/types/known/fieldmaskpb"

	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

func requireFolderCode(t *testing.T, err error, code codes.Code) {
	t.Helper()
	require.Error(t, err)
	require.Equal(t, code, status.Code(err), err.Error())
}

func createTestFolder(ctx context.Context, t *testing.T, service *APIService, user *store.User, folder *apipb.Folder) *apipb.Folder {
	t.Helper()
	created, err := service.CreateFolder(userCtx(ctx, user.ID), &apipb.CreateFolderRequest{Folder: folder})
	require.NoError(t, err)
	return created
}

func createFolderTestSpace(ctx context.Context, t *testing.T, service *APIService, owner *store.User, title string) *apipb.Space {
	t.Helper()
	space, err := service.CreateSpace(userCtx(ctx, owner.ID), &apipb.CreateSpaceRequest{Space: &apipb.Space{Title: title}})
	require.NoError(t, err)
	return space
}

func renameFolderRequest(name, title string) *apipb.UpdateFolderRequest {
	return &apipb.UpdateFolderRequest{
		Folder:     &apipb.Folder{Name: name, Title: title},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"title"}},
	}
}

func TestFolderServiceRequiresAuthentication(t *testing.T) {
	ctx := context.Background()
	service := newIntegrationService(t)

	_, err := service.ListFolders(ctx, &apipb.ListFoldersRequest{})
	requireFolderCode(t, err, codes.Unauthenticated)
	_, err = service.CreateFolder(ctx, &apipb.CreateFolderRequest{Folder: &apipb.Folder{Title: "Inbox"}})
	requireFolderCode(t, err, codes.Unauthenticated)
	_, err = service.UpdateFolder(ctx, renameFolderRequest("folders/abc", "Renamed"))
	requireFolderCode(t, err, codes.Unauthenticated)
	_, err = service.DeleteFolder(ctx, &apipb.DeleteFolderRequest{Name: "folders/abc"})
	requireFolderCode(t, err, codes.Unauthenticated)
}

func TestFolderServicePersonalFolders(t *testing.T) {
	ctx := context.Background()
	service := newIntegrationService(t)
	owner := createSpaceTestUser(ctx, t, service, "folder-owner", store.RoleUser)
	other := createSpaceTestUser(ctx, t, service, "folder-other", store.RoleUser)

	root := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: " Projects ", SortOrder: 3})
	require.Regexp(t, `^folders/.+`, root.Name)
	require.Nil(t, root.Space)
	require.Nil(t, root.Parent)
	require.Equal(t, "Projects", root.Title)
	require.Equal(t, int32(3), root.SortOrder)
	require.NotNil(t, root.CreateTime)
	require.NotNil(t, root.UpdateTime)

	child := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "Memos", Parent: proto.String(root.Name)})
	require.Equal(t, root.Name, child.GetParent())
	require.Nil(t, child.Space)

	listed, err := service.ListFolders(userCtx(ctx, owner.ID), &apipb.ListFoldersRequest{})
	require.NoError(t, err)
	require.Len(t, listed.Folders, 2)
	require.Equal(t, root.Name, listed.Folders[0].Name)
	require.Nil(t, listed.Folders[0].Parent)
	require.Equal(t, child.Name, listed.Folders[1].Name)
	require.Equal(t, root.Name, listed.Folders[1].GetParent())

	otherListed, err := service.ListFolders(userCtx(ctx, other.ID), &apipb.ListFoldersRequest{})
	require.NoError(t, err)
	require.Empty(t, otherListed.Folders)

	_, err = service.UpdateFolder(userCtx(ctx, other.ID), renameFolderRequest(root.Name, "Stolen"))
	requireFolderCode(t, err, codes.NotFound)
	_, err = service.DeleteFolder(userCtx(ctx, other.ID), &apipb.DeleteFolderRequest{Name: child.Name})
	requireFolderCode(t, err, codes.NotFound)
	_, err = service.CreateFolder(userCtx(ctx, other.ID), &apipb.CreateFolderRequest{Folder: &apipb.Folder{Title: "Intruder", Parent: proto.String(root.Name)}})
	requireFolderCode(t, err, codes.NotFound)

	renamed, err := service.UpdateFolder(userCtx(ctx, owner.ID), renameFolderRequest(root.Name, "Work"))
	require.NoError(t, err)
	require.Equal(t, "Work", renamed.Title)
	require.Equal(t, root.Name, renamed.Name)

	moved, err := service.UpdateFolder(userCtx(ctx, owner.ID), &apipb.UpdateFolderRequest{
		Folder:     &apipb.Folder{Name: child.Name, SortOrder: 7},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"parent", "sort_order"}},
	})
	require.NoError(t, err)
	require.Nil(t, moved.Parent, "an empty parent moves the folder to the top level")
	require.Equal(t, int32(7), moved.SortOrder)

	_, err = service.DeleteFolder(userCtx(ctx, owner.ID), &apipb.DeleteFolderRequest{Name: child.Name})
	require.NoError(t, err)
	_, err = service.DeleteFolder(userCtx(ctx, owner.ID), &apipb.DeleteFolderRequest{Name: child.Name})
	requireFolderCode(t, err, codes.NotFound)
}

func TestFolderServiceSpaceFolders(t *testing.T) {
	ctx := context.Background()
	service := newIntegrationService(t)
	memberA := createSpaceTestUser(ctx, t, service, "folder-member-a", store.RoleUser)
	memberB := createSpaceTestUser(ctx, t, service, "folder-member-b", store.RoleUser)
	outsider := createSpaceTestUser(ctx, t, service, "folder-outsider", store.RoleUser)
	invitee := createSpaceTestUser(ctx, t, service, "folder-invitee", store.RoleUser)
	space := createFolderTestSpace(ctx, t, service, memberA, "Team")
	inviteAndAcceptSpaceTestUser(ctx, t, service, memberA, memberB, space, apipb.SpaceMember_USER)
	inviteSpaceTestUser(ctx, t, service, memberA, invitee, space, apipb.SpaceMember_USER)

	parent := createTestFolder(ctx, t, service, memberA, &apipb.Folder{Title: "Docs", Space: proto.String(space.Name)})
	require.Equal(t, space.Name, parent.GetSpace())
	other := createTestFolder(ctx, t, service, memberA, &apipb.Folder{Title: "Archive", Space: proto.String(space.Name)})

	for _, user := range []*store.User{outsider, invitee} {
		_, err := service.ListFolders(userCtx(ctx, user.ID), &apipb.ListFoldersRequest{Space: space.Name})
		requireFolderCode(t, err, codes.NotFound)
		_, err = service.CreateFolder(userCtx(ctx, user.ID), &apipb.CreateFolderRequest{Folder: &apipb.Folder{Title: "Intruder", Space: proto.String(space.Name)}})
		requireFolderCode(t, err, codes.NotFound)
		_, err = service.UpdateFolder(userCtx(ctx, user.ID), renameFolderRequest(parent.Name, "Stolen"))
		requireFolderCode(t, err, codes.NotFound)
		_, err = service.DeleteFolder(userCtx(ctx, user.ID), &apipb.DeleteFolderRequest{Name: other.Name})
		requireFolderCode(t, err, codes.NotFound)
	}

	listed, err := service.ListFolders(userCtx(ctx, memberB.ID), &apipb.ListFoldersRequest{Space: space.Name})
	require.NoError(t, err)
	require.Len(t, listed.Folders, 2)
	for _, folder := range listed.Folders {
		require.Equal(t, space.Name, folder.GetSpace())
	}

	renamed, err := service.UpdateFolder(userCtx(ctx, memberB.ID), renameFolderRequest(parent.Name, "Guides"))
	require.NoError(t, err)
	require.Equal(t, "Guides", renamed.Title)
	require.Equal(t, space.Name, renamed.GetSpace())

	moved, err := service.UpdateFolder(userCtx(ctx, memberB.ID), &apipb.UpdateFolderRequest{
		Folder:     &apipb.Folder{Name: other.Name, Parent: proto.String(parent.Name)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"parent"}},
	})
	require.NoError(t, err)
	require.Equal(t, parent.Name, moved.GetParent())

	_, err = service.DeleteFolder(userCtx(ctx, memberB.ID), &apipb.DeleteFolderRequest{Name: parent.Name})
	requireFolderCode(t, err, codes.FailedPrecondition)
	_, err = service.DeleteFolder(userCtx(ctx, memberB.ID), &apipb.DeleteFolderRequest{Name: other.Name})
	require.NoError(t, err)
	_, err = service.DeleteFolder(userCtx(ctx, memberB.ID), &apipb.DeleteFolderRequest{Name: parent.Name})
	require.NoError(t, err)

	personal, err := service.ListFolders(userCtx(ctx, memberA.ID), &apipb.ListFoldersRequest{})
	require.NoError(t, err)
	require.Empty(t, personal.Folders, "space folders are not personal folders")
}

func TestFolderServiceValidation(t *testing.T) {
	ctx := context.Background()
	service := newIntegrationService(t)
	owner := createSpaceTestUser(ctx, t, service, "folder-validator", store.RoleUser)
	ownerCtx := userCtx(ctx, owner.ID)
	spaceA := createFolderTestSpace(ctx, t, service, owner, "Space A")
	spaceB := createFolderTestSpace(ctx, t, service, owner, "Space B")

	root := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "Root"})
	child := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "Child", Parent: proto.String(root.Name)})
	grandchild := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "Grandchild", Parent: proto.String(child.Name)})
	inSpaceA := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "A", Space: proto.String(spaceA.Name)})

	_, err := service.CreateFolder(ownerCtx, &apipb.CreateFolderRequest{})
	requireFolderCode(t, err, codes.InvalidArgument)
	_, err = service.CreateFolder(ownerCtx, &apipb.CreateFolderRequest{Folder: &apipb.Folder{Title: "  "}})
	requireFolderCode(t, err, codes.InvalidArgument)
	_, err = service.CreateFolder(ownerCtx, &apipb.CreateFolderRequest{Folder: &apipb.Folder{Title: "Child", Parent: proto.String(root.Name)}})
	requireFolderCode(t, err, codes.InvalidArgument)
	_, err = service.CreateFolder(ownerCtx, &apipb.CreateFolderRequest{Folder: &apipb.Folder{Title: "Cross", Space: proto.String(spaceB.Name), Parent: proto.String(inSpaceA.Name)}})
	requireFolderCode(t, err, codes.InvalidArgument)
	_, err = service.CreateFolder(ownerCtx, &apipb.CreateFolderRequest{Folder: &apipb.Folder{Title: "Mixed", Parent: proto.String(inSpaceA.Name)}})
	requireFolderCode(t, err, codes.InvalidArgument)
	_, err = service.CreateFolder(ownerCtx, &apipb.CreateFolderRequest{Folder: &apipb.Folder{Title: "Bad", Parent: proto.String("not-a-folder")}})
	requireFolderCode(t, err, codes.InvalidArgument)

	_, err = service.UpdateFolder(ownerCtx, renameFolderRequest(child.Name, " "))
	requireFolderCode(t, err, codes.InvalidArgument)
	_, err = service.UpdateFolder(ownerCtx, &apipb.UpdateFolderRequest{Folder: &apipb.Folder{Name: child.Name}})
	requireFolderCode(t, err, codes.InvalidArgument)
	_, err = service.UpdateFolder(ownerCtx, &apipb.UpdateFolderRequest{Folder: &apipb.Folder{Name: child.Name}, UpdateMask: &fieldmaskpb.FieldMask{}})
	requireFolderCode(t, err, codes.InvalidArgument)
	_, err = service.UpdateFolder(ownerCtx, &apipb.UpdateFolderRequest{
		Folder:     &apipb.Folder{Name: child.Name, Space: proto.String(spaceA.Name)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"space"}},
	})
	requireFolderCode(t, err, codes.InvalidArgument)
	_, err = service.UpdateFolder(ownerCtx, &apipb.UpdateFolderRequest{UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"title"}}})
	requireFolderCode(t, err, codes.InvalidArgument)

	sibling := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "Sibling", Parent: proto.String(root.Name)})
	_, err = service.UpdateFolder(ownerCtx, renameFolderRequest(sibling.Name, "Child"))
	requireFolderCode(t, err, codes.InvalidArgument)

	for _, target := range []string{root.Name, grandchild.Name} {
		_, err = service.UpdateFolder(ownerCtx, &apipb.UpdateFolderRequest{
			Folder:     &apipb.Folder{Name: root.Name, Parent: proto.String(target)},
			UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"parent"}},
		})
		requireFolderCode(t, err, codes.InvalidArgument)
	}
	_, err = service.UpdateFolder(ownerCtx, &apipb.UpdateFolderRequest{
		Folder:     &apipb.Folder{Name: child.Name, Parent: proto.String(inSpaceA.Name)},
		UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"parent"}},
	})
	requireFolderCode(t, err, codes.InvalidArgument)

	_, err = service.DeleteFolder(ownerCtx, &apipb.DeleteFolderRequest{Name: root.Name})
	requireFolderCode(t, err, codes.FailedPrecondition)
	_, err = service.DeleteFolder(ownerCtx, &apipb.DeleteFolderRequest{Name: "folders/missing"})
	requireFolderCode(t, err, codes.NotFound)
	_, err = service.ListFolders(ownerCtx, &apipb.ListFoldersRequest{Space: "bad"})
	requireFolderCode(t, err, codes.InvalidArgument)
}

func TestFolderServiceDeleteFolderWithMemo(t *testing.T) {
	ctx := context.Background()
	service := newIntegrationService(t)
	owner := createSpaceTestUser(ctx, t, service, "folder-memo-owner", store.RoleUser)
	folder := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "Holds a memo"})
	stored := getStoredTestFolder(ctx, t, service, folder.Name)

	_, err := service.Store.CreateMemo(ctx, &store.Memo{
		UID:        "folder-memo",
		CreatorID:  owner.ID,
		Content:    "filed",
		Visibility: store.Private,
		FolderID:   &stored.ID,
	})
	require.NoError(t, err)

	_, err = service.DeleteFolder(userCtx(ctx, owner.ID), &apipb.DeleteFolderRequest{Name: folder.Name})
	requireFolderCode(t, err, codes.FailedPrecondition)
}

func getStoredTestFolder(ctx context.Context, t *testing.T, service *APIService, name string) *store.Folder {
	t.Helper()
	uid, err := ExtractFolderUIDFromName(name)
	require.NoError(t, err)
	folder, err := service.Store.GetFolder(ctx, &store.FindFolder{UID: &uid})
	require.NoError(t, err)
	require.NotNil(t, folder)
	return folder
}

func TestFolderMemoFilterRequiresFolderAccess(t *testing.T) {
	ctx := context.Background()
	service := newIntegrationService(t)
	owner := createSpaceTestUser(ctx, t, service, "folder-filter-owner", store.RoleUser)
	member := createSpaceTestUser(ctx, t, service, "folder-filter-member", store.RoleUser)
	outsider := createSpaceTestUser(ctx, t, service, "folder-filter-outsider", store.RoleUser)
	space := createFolderTestSpace(ctx, t, service, owner, "Filter space")
	inviteAndAcceptSpaceTestUser(ctx, t, service, owner, member, space, apipb.SpaceMember_USER)

	spaceFolder := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "Shared", Space: proto.String(space.Name)})
	personalFolder := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "Mine"})

	listWith := func(user *store.User, filter string) error {
		_, err := service.ListMemos(userCtx(ctx, user.ID), &apipb.ListMemosRequest{Filter: filter})
		return err
	}
	equals := func(name string) string { return fmt.Sprintf(`folder == %q`, name) }
	in := func(names ...string) string {
		quoted := ""
		for i, name := range names {
			if i > 0 {
				quoted += ", "
			}
			quoted += fmt.Sprintf("%q", name)
		}
		return "folder in [" + quoted + "]"
	}

	require.NoError(t, listWith(owner, equals(spaceFolder.Name)))
	require.NoError(t, listWith(owner, equals(personalFolder.Name)))
	require.NoError(t, listWith(owner, in(spaceFolder.Name, personalFolder.Name)))
	require.NoError(t, listWith(member, equals(spaceFolder.Name)))
	require.NoError(t, listWith(member, `folder == null`))
	require.NoError(t, listWith(outsider, `folder == null`))

	requireFolderCode(t, listWith(outsider, equals(spaceFolder.Name)), codes.NotFound)
	requireFolderCode(t, listWith(outsider, `!(`+equals(spaceFolder.Name)+`)`), codes.NotFound)
	requireFolderCode(t, listWith(member, equals(personalFolder.Name)), codes.NotFound)
	requireFolderCode(t, listWith(member, in(spaceFolder.Name, personalFolder.Name)), codes.NotFound)
	requireFolderCode(t, listWith(outsider, in(spaceFolder.Name)), codes.NotFound)
	requireFolderCode(t, listWith(owner, equals("folders/missing")), codes.NotFound)

	_, err := service.ListMemos(ctx, &apipb.ListMemosRequest{Filter: equals(spaceFolder.Name)})
	requireFolderCode(t, err, codes.Unauthenticated)

	names := make([]string, 0, maxFilterFolderNames+1)
	for i := range maxFilterFolderNames + 1 {
		names = append(names, fmt.Sprintf("folders/f%d", i))
	}
	requireFolderCode(t, listWith(owner, in(names[:maxFilterFolderNames]...)), codes.NotFound)
	requireFolderCode(t, listWith(owner, in(names...)), codes.InvalidArgument)
}

func TestFolderServiceMoveRequiresVisibleParent(t *testing.T) {
	ctx := context.Background()
	service := newIntegrationService(t)
	owner := createSpaceTestUser(ctx, t, service, "folder-move-owner", store.RoleUser)
	other := createSpaceTestUser(ctx, t, service, "folder-move-other", store.RoleUser)
	ownerCtx := userCtx(ctx, owner.ID)
	spaceA := createFolderTestSpace(ctx, t, service, owner, "Move A")
	spaceB := createFolderTestSpace(ctx, t, service, owner, "Move B")
	foreignSpace := createFolderTestSpace(ctx, t, service, other, "Foreign")

	inA := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "In A", Space: proto.String(spaceA.Name)})
	inB := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "In B", Space: proto.String(spaceB.Name)})
	othersPersonal := createTestFolder(ctx, t, service, other, &apipb.Folder{Title: "Theirs"})
	inForeignSpace := createTestFolder(ctx, t, service, other, &apipb.Folder{Title: "Foreign", Space: proto.String(foreignSpace.Name)})
	mine := createTestFolder(ctx, t, service, owner, &apipb.Folder{Title: "Mine"})

	moveUnder := func(name, parent string) error {
		_, err := service.UpdateFolder(ownerCtx, &apipb.UpdateFolderRequest{
			Folder:     &apipb.Folder{Name: name, Parent: proto.String(parent)},
			UpdateMask: &fieldmaskpb.FieldMask{Paths: []string{"parent"}},
		})
		return err
	}
	requireFolderCode(t, moveUnder(mine.Name, othersPersonal.Name), codes.NotFound)
	requireFolderCode(t, moveUnder(inA.Name, inForeignSpace.Name), codes.NotFound)
	requireFolderCode(t, moveUnder(inA.Name, inB.Name), codes.InvalidArgument)
}
