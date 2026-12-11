package api

import (
	"context"
	"strings"

	"github.com/pkg/errors"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/types/known/emptypb"

	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

// resolveFolderForUser resolves a folder the user may see and manage: a space
// folder requires active membership of its space, and a personal folder must
// be the user's own. Any other folder is reported as NotFound so that its
// existence stays hidden.
func (s *APIService) resolveFolderForUser(ctx context.Context, name string, user *store.User) (*store.Folder, error) {
	uid, err := ExtractFolderUIDFromName(name)
	if err != nil {
		return nil, status.Errorf(codes.InvalidArgument, "invalid folder name: %v", err)
	}
	folder, err := s.Store.GetFolder(ctx, &store.FindFolder{UID: &uid})
	if err != nil {
		return nil, status.Errorf(codes.Internal, "failed to get folder: %v", err)
	}
	if folder == nil {
		return nil, status.Error(codes.NotFound, "folder not found")
	}
	if folder.SpaceID == nil {
		if folder.CreatorID != user.ID {
			return nil, status.Error(codes.NotFound, "folder not found")
		}
		return folder, nil
	}
	active, err := s.isActiveSpaceMember(ctx, *folder.SpaceID, user.ID)
	if err != nil {
		return nil, status.Errorf(codes.Internal, "failed to resolve space membership: %v", err)
	}
	if !active {
		return nil, status.Error(codes.NotFound, "folder not found")
	}
	return folder, nil
}

func mapFolderMutationError(err error, operation string) error {
	switch {
	case err == nil:
		return nil
	case errors.Is(err, store.ErrFolderNotFound), errors.Is(err, store.ErrFolderPermissionDenied):
		return status.Error(codes.NotFound, "folder not found")
	case errors.Is(err, store.ErrFolderTitleConflict):
		return status.Error(codes.InvalidArgument, "a sibling folder already uses this title")
	case errors.Is(err, store.ErrFolderInvalidParent):
		return status.Error(codes.InvalidArgument, "invalid parent folder")
	case errors.Is(err, store.ErrFolderNotEmpty):
		return status.Error(codes.FailedPrecondition, "folder still holds folders or memos")
	default:
		return status.Errorf(codes.Internal, "%s: %v", operation, err)
	}
}

// convertFolderForResponse converts one folder, looking up its space and
// parent to name them.
func (s *APIService) convertFolderForResponse(ctx context.Context, folder *store.Folder) (*apipb.Folder, error) {
	spaceUID := ""
	if folder.SpaceID != nil {
		space, err := s.Store.GetSpace(ctx, &store.FindSpace{ID: folder.SpaceID})
		if err != nil {
			return nil, status.Errorf(codes.Internal, "failed to get folder space: %v", err)
		}
		if space == nil {
			return nil, status.Error(codes.NotFound, "folder not found")
		}
		spaceUID = space.UID
	}
	parentUID := ""
	if folder.ParentID != nil {
		parent, err := s.Store.GetFolder(ctx, &store.FindFolder{ID: folder.ParentID})
		if err != nil {
			return nil, status.Errorf(codes.Internal, "failed to get parent folder: %v", err)
		}
		if parent == nil {
			return nil, status.Error(codes.Internal, "parent folder is missing")
		}
		parentUID = parent.UID
	}
	return convertFolderFromStore(folder, spaceUID, parentUID), nil
}

// ListFolders lists a space's folders for an active member, or the caller's
// personal folders when no space is given.
func (s *APIService) ListFolders(ctx context.Context, request *apipb.ListFoldersRequest) (*apipb.ListFoldersResponse, error) {
	currentUser, err := s.requireCurrentSpaceUser(ctx)
	if err != nil {
		return nil, err
	}
	find := &store.FindFolder{Personal: true, CreatorID: &currentUser.ID}
	spaceUID := ""
	if request.Space != "" {
		space, _, err := s.resolveMemberSpace(ctx, request.Space, currentUser)
		if err != nil {
			return nil, err
		}
		find = &store.FindFolder{SpaceID: &space.ID}
		spaceUID = space.UID
	}
	folders, err := s.Store.ListFolders(ctx, find)
	if err != nil {
		return nil, status.Errorf(codes.Internal, "failed to list folders: %v", err)
	}
	uidsByID := make(map[int32]string, len(folders))
	for _, folder := range folders {
		uidsByID[folder.ID] = folder.UID
	}
	response := &apipb.ListFoldersResponse{Folders: make([]*apipb.Folder, 0, len(folders))}
	for _, folder := range folders {
		parentUID := ""
		if folder.ParentID != nil {
			parentUID = uidsByID[*folder.ParentID]
		}
		response.Folders = append(response.Folders, convertFolderFromStore(folder, spaceUID, parentUID))
	}
	return response, nil
}

// CreateFolder creates a space folder for an active member of the space, or a
// personal folder owned by the caller.
func (s *APIService) CreateFolder(ctx context.Context, request *apipb.CreateFolderRequest) (*apipb.Folder, error) {
	currentUser, err := s.requireCurrentSpaceUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.GetFolder() == nil {
		return nil, status.Error(codes.InvalidArgument, "folder is required")
	}
	title := strings.TrimSpace(request.Folder.Title)
	if title == "" {
		return nil, status.Error(codes.InvalidArgument, "folder title is required")
	}
	uid, err := ValidateAndGenerateFolderUID("")
	if err != nil {
		return nil, err
	}
	create := &store.Folder{
		UID:       uid,
		CreatorID: currentUser.ID,
		Title:     title,
		SortOrder: request.Folder.SortOrder,
	}
	spaceUID := ""
	if spaceName := request.Folder.GetSpace(); spaceName != "" {
		space, _, err := s.resolveMemberSpace(ctx, spaceName, currentUser)
		if err != nil {
			return nil, err
		}
		create.SpaceID = &space.ID
		spaceUID = space.UID
	}
	parentUID := ""
	if parentName := request.Folder.GetParent(); parentName != "" {
		parent, err := s.resolveFolderForUser(ctx, parentName, currentUser)
		if err != nil {
			return nil, err
		}
		if !parent.CanParent(create.SpaceID, create.CreatorID) {
			return nil, status.Error(codes.InvalidArgument, "parent folder must belong to the same space or owner")
		}
		create.ParentID = &parent.ID
		parentUID = parent.UID
	}
	created, err := s.Store.CreateFolder(ctx, create)
	if err != nil {
		return nil, mapFolderMutationError(err, "failed to create folder")
	}
	return convertFolderFromStore(created, spaceUID, parentUID), nil
}

// UpdateFolder renames, moves, or reorders a folder the caller can manage.
func (s *APIService) UpdateFolder(ctx context.Context, request *apipb.UpdateFolderRequest) (*apipb.Folder, error) {
	currentUser, err := s.requireCurrentSpaceUser(ctx)
	if err != nil {
		return nil, err
	}
	if request.GetFolder() == nil {
		return nil, status.Error(codes.InvalidArgument, "folder is required")
	}
	if request.UpdateMask == nil || len(request.UpdateMask.Paths) == 0 {
		return nil, status.Error(codes.InvalidArgument, "update mask is required")
	}
	folder, err := s.resolveFolderForUser(ctx, request.Folder.Name, currentUser)
	if err != nil {
		return nil, err
	}

	update := &store.UpdateFolder{ID: folder.ID}
	for _, path := range request.UpdateMask.Paths {
		switch path {
		case "title":
			title := strings.TrimSpace(request.Folder.Title)
			if title == "" {
				return nil, status.Error(codes.InvalidArgument, "folder title is required")
			}
			update.Title = &title
		case "parent":
			parentName := request.Folder.GetParent()
			if parentName == "" {
				update.MoveToRoot = true
				continue
			}
			parent, err := s.resolveFolderForUser(ctx, parentName, currentUser)
			if err != nil {
				return nil, err
			}
			if !parent.CanParent(folder.SpaceID, folder.CreatorID) {
				return nil, status.Error(codes.InvalidArgument, "parent folder must belong to the same space or owner")
			}
			if folder.Contains(parent) {
				return nil, status.Error(codes.InvalidArgument, "a folder cannot move into itself or its descendants")
			}
			update.ParentID = &parent.ID
		case "sort_order":
			sortOrder := request.Folder.SortOrder
			update.SortOrder = &sortOrder
		default:
			return nil, status.Errorf(codes.InvalidArgument, "unsupported update mask path: %s", path)
		}
	}
	updated, err := s.Store.UpdateFolder(ctx, update)
	if err != nil {
		return nil, mapFolderMutationError(err, "failed to update folder")
	}
	if updated == nil {
		return nil, status.Error(codes.NotFound, "folder not found")
	}
	return s.convertFolderForResponse(ctx, updated)
}

// DeleteFolder deletes an empty folder the caller can manage.
func (s *APIService) DeleteFolder(ctx context.Context, request *apipb.DeleteFolderRequest) (*emptypb.Empty, error) {
	currentUser, err := s.requireCurrentSpaceUser(ctx)
	if err != nil {
		return nil, err
	}
	folder, err := s.resolveFolderForUser(ctx, request.Name, currentUser)
	if err != nil {
		return nil, err
	}
	if err := s.Store.DeleteFolder(ctx, &store.DeleteFolder{ID: folder.ID}); err != nil {
		return nil, mapFolderMutationError(err, "failed to delete folder")
	}
	return &emptypb.Empty{}, nil
}
