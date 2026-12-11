package mysql

import (
	"context"
	"database/sql"
	"strings"
	"time"

	"github.com/pkg/errors"

	"github.com/usememos/memos/store"
)

const mysqlFolderColumns = "`id`, `uid`, `creator_id`, `space_id`, `parent_id`, `path`, `title`, `sort_order`, `created_ts`, `updated_ts`"

func (d *DB) CreateFolder(ctx context.Context, create *store.Folder) (*store.Folder, error) {
	tx, err := d.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, errors.Wrap(err, "failed to start folder create transaction")
	}
	defer func() { _ = tx.Rollback() }()

	parentPath := ""
	if create.ParentID != nil {
		// Lock the parent so a concurrent move or delete observes the new child.
		parent, err := getMySQLFolder(ctx, tx, *create.ParentID, true)
		if err != nil {
			return nil, err
		}
		if parent == nil || !parent.CanParent(create.SpaceID, create.CreatorID) {
			return nil, store.ErrFolderInvalidParent
		}
		parentPath = parent.Path
	}
	if err := checkMySQLFolderTitle(ctx, tx, create.Title, create.ParentID, create.SpaceID, create.CreatorID, 0); err != nil {
		return nil, err
	}

	result, err := tx.ExecContext(ctx, "INSERT INTO `folder` (`uid`, `creator_id`, `space_id`, `parent_id`, `path`, `title`, `sort_order`) VALUES (?, ?, ?, ?, '', ?, ?)",
		create.UID, create.CreatorID, create.SpaceID, create.ParentID, create.Title, create.SortOrder)
	if err != nil {
		return nil, errors.Wrap(err, "failed to create folder")
	}
	rawID, err := result.LastInsertId()
	if err != nil {
		return nil, err
	}
	id := int32(rawID)
	if _, err := tx.ExecContext(ctx, "UPDATE `folder` SET `path` = ? WHERE `id` = ?", store.FolderChildPath(parentPath, id), id); err != nil {
		return nil, errors.Wrap(err, "failed to set folder path")
	}
	folder, err := getMySQLFolder(ctx, tx, id, false)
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
	if find.ID != nil {
		where, args = append(where, "`id` = ?"), append(args, *find.ID)
	}
	if find.UID != nil {
		where, args = append(where, "`uid` = ?"), append(args, *find.UID)
	}
	if len(find.IDList) > 0 {
		placeholders := make([]string, 0, len(find.IDList))
		for _, id := range find.IDList {
			placeholders = append(placeholders, "?")
			args = append(args, id)
		}
		where = append(where, "`id` IN ("+strings.Join(placeholders, ", ")+")")
	}
	if find.Personal {
		where = append(where, "`space_id` IS NULL")
	} else if find.SpaceID != nil {
		where, args = append(where, "`space_id` = ?"), append(args, *find.SpaceID)
	}
	if find.CreatorID != nil {
		where, args = append(where, "`creator_id` = ?"), append(args, *find.CreatorID)
	}
	if find.PathPrefix != nil {
		where, args = append(where, "`path` LIKE ?"), append(args, *find.PathPrefix+"%")
	}
	query := "SELECT " + mysqlFolderColumns + " FROM `folder` WHERE " + strings.Join(where, " AND ") +
		" ORDER BY `parent_id` IS NOT NULL, `parent_id`, `sort_order`, `title`, `id`"
	rows, err := d.db.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	folders := []*store.Folder{}
	for rows.Next() {
		folder, err := scanMySQLFolder(rows)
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

	folder, err := getMySQLFolder(ctx, tx, update.ID, true)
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
		parent, err := getMySQLFolder(ctx, tx, *update.ParentID, true)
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
		if err := checkMySQLFolderTitle(ctx, tx, title, parentID, folder.SpaceID, folder.CreatorID, folder.ID); err != nil {
			return nil, err
		}
	}
	if path != folder.Path {
		// Lock the subtree first so a child created under a locked descendant
		// commits before the rewrite reads the subtree.
		if err := lockMySQLFolderSubtree(ctx, tx, folder.Path); err != nil {
			return nil, err
		}
		if _, err := tx.ExecContext(ctx, "UPDATE `folder` SET `path` = CONCAT(?, SUBSTRING(`path`, ?)) WHERE `path` LIKE ?",
			path, len(folder.Path)+1, folder.Path+"%"); err != nil {
			return nil, errors.Wrap(err, "failed to move folder subtree")
		}
	}

	sets, args := []string{"`updated_ts` = ?"}, []any{time.Now().Unix()}
	if update.Title != nil {
		sets, args = append(sets, "`title` = ?"), append(args, title)
	}
	if moving {
		sets, args = append(sets, "`parent_id` = ?"), append(args, parentID)
	}
	if update.SortOrder != nil {
		sets, args = append(sets, "`sort_order` = ?"), append(args, *update.SortOrder)
	}
	args = append(args, folder.ID)
	if _, err := tx.ExecContext(ctx, "UPDATE `folder` SET "+strings.Join(sets, ", ")+" WHERE `id` = ?", args...); err != nil {
		return nil, errors.Wrap(err, "failed to update folder")
	}
	updated, err := getMySQLFolder(ctx, tx, folder.ID, false)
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
	folder, err := getMySQLFolder(ctx, tx, delete.ID, true)
	if err != nil {
		return err
	}
	if folder == nil {
		return store.ErrFolderNotFound
	}
	for _, query := range []string{
		"SELECT 1 FROM `folder` WHERE `parent_id` = ? LIMIT 1",
		"SELECT 1 FROM `memo` WHERE `folder_id` = ? LIMIT 1",
	} {
		var found int
		if err := tx.QueryRowContext(ctx, query, delete.ID).Scan(&found); err == nil {
			return store.ErrFolderNotEmpty
		} else if !errors.Is(err, sql.ErrNoRows) {
			return errors.Wrap(err, "failed to check folder contents")
		}
	}
	if _, err := tx.ExecContext(ctx, "DELETE FROM `folder` WHERE `id` = ?", delete.ID); err != nil {
		return errors.Wrap(err, "failed to delete folder")
	}
	return tx.Commit()
}

func getMySQLFolder(ctx context.Context, tx *sql.Tx, id int32, forUpdate bool) (*store.Folder, error) {
	query := "SELECT " + mysqlFolderColumns + " FROM `folder` WHERE `id` = ?"
	if forUpdate {
		query += " FOR UPDATE"
	}
	folder, err := scanMySQLFolder(tx.QueryRowContext(ctx, query, id))
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return folder, err
}

func lockMySQLFolderSubtree(ctx context.Context, tx *sql.Tx, path string) error {
	rows, err := tx.QueryContext(ctx, "SELECT `id` FROM `folder` WHERE `path` LIKE ? FOR UPDATE", path+"%")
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

func scanMySQLFolder(row interface{ Scan(...any) error }) (*store.Folder, error) {
	folder := &store.Folder{}
	if err := row.Scan(&folder.ID, &folder.UID, &folder.CreatorID, &folder.SpaceID, &folder.ParentID, &folder.Path,
		&folder.Title, &folder.SortOrder, &folder.CreatedTs, &folder.UpdatedTs); err != nil {
		return nil, err
	}
	return folder, nil
}

// checkMySQLFolderTitle rejects a title already used by a sibling. Root
// siblings share the space, or for personal folders the creator. Titles are
// compared byte for byte regardless of the column collation.
func checkMySQLFolderTitle(ctx context.Context, tx *sql.Tx, title string, parentID, spaceID *int32, creatorID, excludeID int32) error {
	where, args := []string{"CAST(`title` AS BINARY) = CAST(? AS BINARY)", "`id` != ?"}, []any{title, excludeID}
	if parentID != nil {
		where, args = append(where, "`parent_id` = ?"), append(args, *parentID)
	} else {
		where = append(where, "`parent_id` IS NULL")
	}
	if spaceID != nil {
		where, args = append(where, "`space_id` = ?"), append(args, *spaceID)
	} else {
		where, args = append(where, "`space_id` IS NULL", "`creator_id` = ?"), append(args, creatorID)
	}
	var found int
	err := tx.QueryRowContext(ctx, "SELECT 1 FROM `folder` WHERE "+strings.Join(where, " AND ")+" LIMIT 1", args...).Scan(&found)
	if err == nil {
		return store.ErrFolderTitleConflict
	}
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	return errors.Wrap(err, "failed to check folder title")
}
