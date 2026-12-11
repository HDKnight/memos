package store

import (
	"context"
	"errors"
	"strconv"
	"strings"

	"github.com/usememos/memos/internal/identifier"
)

var (
	// ErrFolderNotFound indicates a missing folder mutation target.
	ErrFolderNotFound = errors.New("folder not found")
	// ErrFolderPermissionDenied indicates that the actor cannot manage a folder.
	ErrFolderPermissionDenied = errors.New("folder permission denied")
	// ErrFolderTitleConflict indicates that a sibling folder already uses the title.
	ErrFolderTitleConflict = errors.New("folder title already used by a sibling")
	// ErrFolderInvalidParent indicates a missing parent, a parent in another
	// space or owned by another user, or a parent inside the folder's own subtree.
	ErrFolderInvalidParent = errors.New("folder parent is invalid")
	// ErrFolderNotEmpty indicates that a folder still has child folders or memos.
	ErrFolderNotEmpty = errors.New("folder is not empty")
)

// Folder groups memos inside a space, or among a user's memos outside any
// space. Path is the materialized chain of ancestor IDs followed by the
// folder's own ID, such as "/3/17/42/".
type Folder struct {
	ID        int32
	UID       string
	CreatorID int32
	SpaceID   *int32
	ParentID  *int32
	Path      string
	Title     string
	SortOrder int32
	CreatedTs int64
	UpdatedTs int64
}

// FindFolder selects folders.
type FindFolder struct {
	ID     *int32
	UID    *string
	IDList []int32
	// SpaceID with Personal=false lists a space's folders.
	SpaceID *int32
	// Personal lists folders without a space created by CreatorID.
	Personal  bool
	CreatorID *int32
	// PathPrefix lists a folder's subtree (the folder included).
	PathPrefix *string
}

// UpdateFolder contains mutable folder fields.
type UpdateFolder struct {
	ID    int32
	Title *string
	// ParentID moves the folder; MoveToRoot moves it to the top level.
	ParentID   *int32
	MoveToRoot bool
	SortOrder  *int32
}

// DeleteFolder identifies an empty folder to delete.
type DeleteFolder struct {
	ID int32
}

// FolderChildPath returns the path of the folder id placed under parentPath,
// or at the top level when parentPath is empty.
func FolderChildPath(parentPath string, id int32) string {
	if parentPath == "" {
		parentPath = "/"
	}
	return parentPath + strconv.FormatInt(int64(id), 10) + "/"
}

// CanParent reports whether f may hold a child folder in spaceID created by
// creatorID: a space folder holds folders of the same space, and a personal
// folder holds personal folders of the same creator.
func (f *Folder) CanParent(spaceID *int32, creatorID int32) bool {
	if f.SpaceID == nil || spaceID == nil {
		return f.SpaceID == nil && spaceID == nil && f.CreatorID == creatorID
	}
	return *f.SpaceID == *spaceID
}

// Contains reports whether other is f or one of its descendants.
func (f *Folder) Contains(other *Folder) bool {
	return strings.HasPrefix(other.Path, f.Path)
}

// CreateFolder creates a folder under an optional parent. The parent must
// belong to the same space, or for personal folders to the same creator.
func (s *Store) CreateFolder(ctx context.Context, create *Folder) (*Folder, error) {
	if create == nil {
		return nil, errors.New("folder is required")
	}
	if !identifier.UIDMatcher.MatchString(create.UID) {
		return nil, errors.New("invalid uid")
	}
	if strings.TrimSpace(create.Title) == "" {
		return nil, errors.New("folder title is required")
	}
	if create.CreatorID <= 0 {
		return nil, errors.New("folder creator is required")
	}
	return s.driver.CreateFolder(ctx, create)
}

// ListFolders returns folders matching find, ordered with root folders first,
// then by sort order, title, and ID.
func (s *Store) ListFolders(ctx context.Context, find *FindFolder) ([]*Folder, error) {
	if find == nil {
		return nil, errors.New("folder find is required")
	}
	if find.Personal && find.CreatorID == nil {
		return nil, errors.New("personal folder listing requires creator")
	}
	return s.driver.ListFolders(ctx, find)
}

// GetFolder returns the first matching folder, or nil when none matches.
func (s *Store) GetFolder(ctx context.Context, find *FindFolder) (*Folder, error) {
	folders, err := s.ListFolders(ctx, find)
	if err != nil {
		return nil, err
	}
	if len(folders) == 0 {
		return nil, nil
	}
	return folders[0], nil
}

// UpdateFolder renames, reorders, or moves a folder. Moving rewrites the
// paths of the whole subtree atomically.
func (s *Store) UpdateFolder(ctx context.Context, update *UpdateFolder) (*Folder, error) {
	if update == nil {
		return nil, errors.New("folder update is required")
	}
	if update.Title != nil && strings.TrimSpace(*update.Title) == "" {
		return nil, errors.New("folder title is required")
	}
	if update.ParentID != nil && update.MoveToRoot {
		return nil, errors.New("folder update cannot set a parent and move to root")
	}
	if update.Title == nil && update.ParentID == nil && !update.MoveToRoot && update.SortOrder == nil {
		return nil, errors.New("folder update requires at least one field")
	}
	return s.driver.UpdateFolder(ctx, update)
}

// DeleteFolder deletes a folder that has no child folders and no memos.
func (s *Store) DeleteFolder(ctx context.Context, delete *DeleteFolder) error {
	if delete == nil || delete.ID <= 0 {
		return errors.New("folder deletion requires a folder")
	}
	return s.driver.DeleteFolder(ctx, delete)
}
