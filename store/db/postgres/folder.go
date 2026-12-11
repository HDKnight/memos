package postgres

import (
	"context"
	"database/sql"
	"fmt"
	"strings"
	"time"

	"github.com/pkg/errors"

	"github.com/usememos/memos/store"
)

const postgresFolderColumns = "id, uid, creator_id, space_id, parent_id, path, title, sort_order, created_ts, updated_ts"

func (d *DB) CreateFolder(ctx context.Context, create *store.Folder) (*store.Folder, error) {
	tx, err := d.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, errors.Wrap(err, "failed to start folder create transaction")
	}
	defer func() { _ = tx.Rollback() }()

	parentPath := ""
	if create.ParentID != nil {
		// Lock the parent so a concurrent move or delete observes the new child.
		parent, err := getPostgresFolder(ctx, tx, *create.ParentID, true)
		if err != nil {
			return nil, err
		}
		if parent == nil || !parent.CanParent(create.SpaceID, create.CreatorID) {
			return nil, store.ErrFolderInvalidParent
		}
		parentPath = parent.Path
	}
	if err := checkPostgresFolderTitle(ctx, tx, create.Title, create.ParentID, create.SpaceID, create.CreatorID, 0); err != nil {
		return nil, err
	}

	var id int32
	if err := tx.QueryRowContext(ctx, "INSERT INTO folder (uid, creator_id, space_id, parent_id, path, title, sort_order) VALUES ($1, $2, $3, $4, '', $5, $6) RETURNING id",
		create.UID, create.CreatorID, create.SpaceID, create.ParentID, create.Title, create.SortOrder).Scan(&id); err != nil {
		return nil, errors.Wrap(err, "failed to create folder")
	}
	if _, err := tx.ExecContext(ctx, "UPDATE folder SET path = $1 WHERE id = $2", store.FolderChildPath(parentPath, id), id); err != nil {
		return nil, errors.Wrap(err, "failed to set folder path")
	}
	folder, err := getPostgresFolder(ctx, tx, id, false)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, errors.Wrap(err, "failed to commit folder create transaction")
	}
	return folder, nil
}

func (d *DB) ListFolders(ctx context.Context, find *store.FindFolder) ([]*store.Folder, error) {
	where, args := []string{"1 = 1"}, []any{}
	add := func(condition string, value any) {
		args = append(args, value)
		where = append(where, fmt.Sprintf(condition, placeholder(len(args))))
	}
	if find.ID != nil {
		add("id = %s", *find.ID)
	}
	if find.UID != nil {
		add("uid = %s", *find.UID)
	}
	if len(find.IDList) > 0 {
		holders := make([]string, 0, len(find.IDList))
		for _, id := range find.IDList {
			args = append(args, id)
			holders = append(holders, placeholder(len(args)))
		}
		where = append(where, "id IN ("+strings.Join(holders, ", ")+")")
	}
	if find.Personal {
		where = append(where, "space_id IS NULL")
	} else if find.SpaceID != nil {
		add("space_id = %s", *find.SpaceID)
	}
	if find.CreatorID != nil {
		add("creator_id = %s", *find.CreatorID)
	}
	if find.PathPrefix != nil {
		add("path LIKE %s", *find.PathPrefix+"%")
	}
	query := "SELECT " + postgresFolderColumns + " FROM folder WHERE " + strings.Join(where, " AND ") +
		" ORDER BY parent_id NULLS FIRST, sort_order, title, id"
	rows, err := d.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	folders := []*store.Folder{}
	for rows.Next() {
		folder, err := scanPostgresFolder(rows)
		if err != nil {
			return nil, err
		}
		folders = append(folders, folder)
	}
	return folders, rows.Err()
}

func (d *DB) UpdateFolder(ctx context.Context, update *store.UpdateFolder) (*store.Folder, error) {
	tx, err := d.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, errors.Wrap(err, "failed to start folder update transaction")
	}
	defer func() { _ = tx.Rollback() }()

	folder, err := getPostgresFolder(ctx, tx, update.ID, true)
	if err != nil {
		return nil, err
	}
	if folder == nil {
		return nil, store.ErrFolderNotFound
	}
	title, parentID, path := folder.Title, folder.ParentID, folder.Path
	if update.Title != nil {
		title = *update.Title
	}
	moving := update.ParentID != nil || update.MoveToRoot
	if update.ParentID != nil {
		parent, err := getPostgresFolder(ctx, tx, *update.ParentID, true)
		if err != nil {
			return nil, err
		}
		if parent == nil || folder.Contains(parent) || !parent.CanParent(folder.SpaceID, folder.CreatorID) {
			return nil, store.ErrFolderInvalidParent
		}
		parentID, path = &parent.ID, store.FolderChildPath(parent.Path, folder.ID)
	} else if update.MoveToRoot {
		parentID, path = nil, store.FolderChildPath("", folder.ID)
	}
	if update.Title != nil || moving {
		if err := checkPostgresFolderTitle(ctx, tx, title, parentID, folder.SpaceID, folder.CreatorID, folder.ID); err != nil {
			return nil, err
		}
	}
	if path != folder.Path {
		// Lock the subtree first: the rewrite below only sees rows in its own
		// snapshot, so a child created under a locked descendant would be missed.
		if err := lockPostgresFolderSubtree(ctx, tx, folder.Path); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE folder SET path = CAST($1 AS TEXT) || substr(path, CAST($2 AS INTEGER)) WHERE path LIKE $3",
			path, len(folder.Path)+1, folder.Path+"%"); err != nil {
			return nil, errors.Wrap(err, "failed to move folder subtree")
		}
	}

	sets, args := []string{}, []any{}
	add := func(field string, value any) {
		args = append(args, value)
		sets = append(sets, field+" = "+placeholder(len(args)))
	}
	add("updated_ts", time.Now().Unix())
	if update.Title != nil {
		add("title", title)
	}
	if moving {
		add("parent_id", parentID)
	}
	if update.SortOrder != nil {
		add("sort_order", *update.SortOrder)
	}
	args = append(args, folder.ID)
	if _, err := tx.ExecContext(ctx, "UPDATE folder SET "+strings.Join(sets, ", ")+" WHERE id = "+placeholder(len(args)), args...); err != nil {
		return nil, errors.Wrap(err, "failed to update folder")
	}
	updated, err := getPostgresFolder(ctx, tx, folder.ID, false)
	if err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, errors.Wrap(err, "failed to commit folder update transaction")
	}
	return updated, nil
}

func (d *DB) DeleteFolder(ctx context.Context, delete *store.DeleteFolder) error {
	tx, err := d.db.BeginTx(ctx, nil)
	if err != nil {
		return errors.Wrap(err, "failed to start folder delete transaction")
	}
	defer func() { _ = tx.Rollback() }()

	// Lock the folder so a concurrent child creation either commits first or
	// observes the deletion.
	folder, err := getPostgresFolder(ctx, tx, delete.ID, true)
	if err != nil {
		return err
	}
	if folder == nil {
		return store.ErrFolderNotFound
	}
	for _, query := range []string{
		"SELECT 1 FROM folder WHERE parent_id = $1 LIMIT 1",
		"SELECT 1 FROM memo WHERE folder_id = $1 LIMIT 1",
	} {
		var found int
		if err := tx.QueryRowContext(ctx, query, delete.ID).Scan(&found); err == nil {
			return store.ErrFolderNotEmpty
		} else if !errors.Is(err, sql.ErrNoRows) {
			return errors.Wrap(err, "failed to check folder contents")
		}
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM folder WHERE id = $1", delete.ID); err != nil {
		return errors.Wrap(err, "failed to delete folder")
	}
	return tx.Commit()
}

func getPostgresFolder(ctx context.Context, tx *sql.Tx, id int32, forUpdate bool) (*store.Folder, error) {
	query := "SELECT " + postgresFolderColumns + " FROM folder WHERE id = $1"
	if forUpdate {
		query += " FOR UPDATE"
	}
	folder, err := scanPostgresFolder(tx.QueryRowContext(ctx, query, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return folder, err
}

func lockPostgresFolderSubtree(ctx context.Context, tx *sql.Tx, path string) error {
	rows, err := tx.QueryContext(ctx, "SELECT id FROM folder WHERE path LIKE $1 FOR UPDATE", path+"%")
	if err != nil {
		return errors.Wrap(err, "failed to lock folder subtree")
	}
	defer rows.Close()
	for rows.Next() {
		var id int32
		if err := rows.Scan(&id); err != nil {
			return errors.Wrap(err, "failed to lock folder subtree")
		}
	}
	return errors.Wrap(rows.Err(), "failed to lock folder subtree")
}

func scanPostgresFolder(row interface{ Scan(...any) error }) (*store.Folder, error) {
	folder := &store.Folder{}
	if err := row.Scan(&folder.ID, &folder.UID, &folder.CreatorID, &folder.SpaceID, &folder.ParentID, &folder.Path,
		&folder.Title, &folder.SortOrder, &folder.CreatedTs, &folder.UpdatedTs); err != nil {
		return nil, err
	}
	return folder, nil
}

// checkPostgresFolderTitle rejects a title already used by a sibling. Root
// siblings share the space, or for personal folders the creator.
func checkPostgresFolderTitle(ctx context.Context, tx *sql.Tx, title string, parentID, spaceID *int32, creatorID, excludeID int32) error {
	where, args := []string{}, []any{}
	add := func(condition string, value any) {
		args = append(args, value)
		where = append(where, fmt.Sprintf(condition, placeholder(len(args))))
	}
	add("title = %s", title)
	add("id != %s", excludeID)
	if parentID != nil {
		add("parent_id = %s", *parentID)
	} else {
		where = append(where, "parent_id IS NULL")
	}
	if spaceID != nil {
		add("space_id = %s", *spaceID)
	} else {
		where = append(where, "space_id IS NULL")
		add("creator_id = %s", creatorID)
	}
	var found int
	err := tx.QueryRowContext(ctx, "SELECT 1 FROM folder WHERE "+strings.Join(where, " AND ")+" LIMIT 1", args...).Scan(&found)
	if err == nil {
		return store.ErrFolderTitleConflict
	}
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	return errors.Wrap(err, "failed to check folder title")
}
