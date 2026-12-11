package api

import (
	"time"

	"google.golang.org/protobuf/types/known/timestamppb"

	apipb "github.com/usememos/memos/proto/gen/api"
	"github.com/usememos/memos/store"
)

func buildFolderName(uid string) string {
	return FolderNamePrefix + uid
}

// convertFolderFromStore converts a store folder. spaceUID and parentUID are
// empty for a personal folder and a top-level folder.
func convertFolderFromStore(folder *store.Folder, spaceUID string, parentUID string) *apipb.Folder {
	if folder == nil {
		return nil
	}
	converted := &apipb.Folder{
		Name:       buildFolderName(folder.UID),
		Title:      folder.Title,
		SortOrder:  folder.SortOrder,
		CreateTime: timestamppb.New(time.Unix(folder.CreatedTs, 0)),
		UpdateTime: timestamppb.New(time.Unix(folder.UpdatedTs, 0)),
	}
	if spaceUID != "" {
		space := buildSpaceName(spaceUID)
		converted.Space = &space
	}
	if parentUID != "" {
		parent := buildFolderName(parentUID)
		converted.Parent = &parent
	}
	return converted
}
