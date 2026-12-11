# 多级文件夹 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 每个空间内部、以及每个用户的个人笔记，都可以建立多级文件夹；一条笔记最多放在一个文件夹里；打开文件夹列出它及所有子孙文件夹中的笔记。

**Architecture:** 新增 `folder` 表（物化路径 `path`）与 `memo.folder_id`；存储层仿照 `space` 的三驱动写法；新增 `FolderService`（proto + gRPC-Gateway + Connect）；memo 过滤语言新增 `folder` 字段，渲染为子树子查询；前端新增侧边栏文件夹树、文件夹筛选、编辑器与卡片上的文件夹操作。

**Tech Stack:** Go（`database/sql`，SQLite/MySQL/PostgreSQL）、protobuf + buf、CEL 过滤、React + React Query + `@usememos/ui`。

**Spec:** `docs/superpowers/specs/2026-12-11-nested-folders-design.md`（必读）。

## Global Constraints

- 空间保持扁平，不嵌套；文件夹是空间内部的归类工具。
- 一条笔记最多放在一个文件夹里，也可以不放。
- 空间内所有 ACTIVE 成员都可以创建、重命名、移动、删除该空间的文件夹。
- 个人文件夹（不属于任何空间）只有创建者本人可见、可管理。
- 打开一个文件夹时，列出该文件夹及其所有子孙文件夹中的笔记。
- 只能删除空文件夹（没有子文件夹、也没有笔记），否则返回 `FAILED_PRECONDITION`，前端提示“请先清空文件夹”。
- 层级深度不限制。
- 子文件夹的 `space_id` 必须与上级相同；个人文件夹的子文件夹必须同属一个创建者。
- 同一上级下 `title` 不能重复（`INVALID_ARGUMENT`）。
- 移动文件夹时，新上级不能是自身或自身的子孙（`INVALID_ARGUMENT`）；同一事务内改写整棵子树的 `path`。
- 笔记的 `folder_id` 必须与笔记的 `space_id` 匹配：笔记在空间 S 中 → 文件夹属于 S；笔记不在空间中 → 文件夹是笔记创建者的个人文件夹。
- 笔记换空间（或移出空间）时，若请求没有同时指定新文件夹，`folder_id` 自动清空。
- 删除空间时连同删除该空间的所有文件夹；删除用户时删除其个人文件夹。
- 资源名：`folders/{folder}`；`path` 形如 `/3/17/42/`（祖先 id 链 + 自身 id，前后带 `/`）。
- 迁移版本：三驱动都加 `store/migration/{sqlite,mysql,postgres}/26.12/01__add_folder.sql`（记录版本 `26.12.2`），并同步三个 `LATEST.sql`，`store/test/migrator_test.go` 的期望版本改为 `26.12.2`。
- 不手改生成代码：改 `.proto` 后在 `proto/` 下运行 `buf generate`、`buf lint`、`buf format -w`；`buf` 路径为 `$(go env GOPATH)\bin\buf.exe`。
- Go 工具链需要 `$env:GOPROXY="https://goproxy.cn,direct"`（本机连不上 proxy.golang.org）。
- 本机没有 Docker：存储层测试只跑 SQLite：`$env:DRIVER="sqlite"; go test ./store/test/... -run <Name> -count=1`。MySQL/PostgreSQL 代码必须按各自驱动现有写法认真对照实现（占位符、RETURNING、反引号、`"user"`），由 CI 验证。
- Go 约定：错误包装用 `github.com/pkg/errors`；服务错误用 `status.Errorf(codes.X, ...)`；导出标识符写以句号结尾的文档注释；遵守 `AGENTS.md`。
- 前端约定：新文案先加 `web/src/locales/en.json`，再补齐全部 47 个语言文件（`zh-Hans`、`zh-Hant` 中文，其余英文），key 以字面量出现在源码；文字用 `mu-*` 类型类，不用 Tailwind 字号；服务端数据走 `web/src/hooks/` 下的 React Query hook。
- Shell 是 Windows PowerShell；仓库换行为 LF。

---

## File Structure

| 文件 | 职责 |
| --- | --- |
| `proto/api/folder_service.proto` | `Folder` 资源与 `FolderService` RPC |
| `proto/api/memo_service.proto` | `Memo.folder` 字段；`ListMemosRequest.filter` 注释加 `folder` |
| `proto/gen/**`、`web/src/types/proto/**` | 生成物 |
| `store/migration/{sqlite,mysql,postgres}/26.12/01__add_folder.sql`、`LATEST.sql` | 表结构 |
| `store/folder.go` | `Folder`、`FindFolder`、`UpdateFolder`、`DeleteFolder`、哨兵错误、Store 方法 |
| `store/driver.go` | Driver 接口新增 folder 方法 |
| `store/db/{sqlite,mysql,postgres}/folder.go` | 三驱动实现 |
| `store/memo.go` 与三驱动 `memo.go`、`memo_attachment.go`、`memo_policy.go` | `memo.folder_id` 读写与校验 |
| `store/db/*/space_delete.go`、`store/db/*/user_delete.go` | 级联删除文件夹 |
| `store/test/folder_test.go`、`store/test/memo_folder_test.go` | 存储层测试 |
| `filter/schema.go`、`filter/render.go`、`filter/README.md` | `folder` 子树过滤 |
| `server/api/folder_service.go`、`folder_service_converters.go`、`resource_name.go` | 服务实现 |
| `server/api/api.go`、`connect_handler.go`、`connect_services.go` 及相关测试 | 注册 |
| `server/api/memo_create_helpers.go`、`memo_service.go`、`memo_service_converter.go`、`memo_access.go` | 笔记的文件夹放置 |
| `server/api/folder_service_test.go`、`server/api/test/memo_folder_test.go` | 接口测试 |
| `web/src/connect.ts`、`web/src/hooks/useFolderQueries.ts` | 客户端与查询 |
| `web/src/lib/folder-tree.ts` | 扁平列表组树、路径、子孙判断（纯函数） |
| `web/src/components/AppSidebar/FoldersSection.tsx`、`FolderTreeRow.tsx`、`FolderDialogs.tsx` | 侧边栏树与对话框 |
| `web/src/contexts/MemoFilterContext.tsx`、`web/src/hooks/useMemoFilters.ts` | `folder` 筛选因子 |
| `web/src/components/FolderBreadcrumb.tsx` | 列表上方面包屑 |
| `web/src/components/FolderPicker.tsx` | 树形选择器（编辑器与“移动到文件夹”共用） |
| `web/src/components/MemoEditor/**` | 编辑器文件夹选择与默认文件夹 |
| `web/src/components/MemoView/components/MemoFolderBadge.tsx`、`MemoActionMenu` | 卡片徽章与“移动到文件夹” |
| `docs/design/folders.md`、`docs/design/multi-spaces.md`（Amendments） | 设计文档 |

---

### Task 1: Proto 定义与生成

**Files:**
- Create: `proto/api/folder_service.proto`
- Modify: `proto/api/memo_service.proto`
- Generated: `proto/gen/**`, `web/src/types/proto/**`
- Modify: `server/api/api.go`（嵌入 `apipb.UnimplementedFolderServiceServer`，保证编译）

**Interfaces:**
- Produces: Go 包 `apipb` 中 `Folder`、`ListFoldersRequest/Response`、`CreateFolderRequest`、`UpdateFolderRequest`、`DeleteFolderRequest`、`FolderServiceServer`；`apiconnect.FolderServiceHandler`；TS `FolderService`、`Folder`；`Memo.Folder *string`（TS `memo.folder?: string`）。

- [ ] **Step 1: 写 `proto/api/folder_service.proto`**

完全仿照 `proto/api/space_service.proto` 的文件头（package、imports、go_package 由 managed 模式处理）、注释风格与注解：

```proto
syntax = "proto3";

package memos.api;

import "google/api/annotations.proto";
import "google/api/client.proto";
import "google/api/field_behavior.proto";
import "google/api/resource.proto";
import "google/protobuf/empty.proto";
import "google/protobuf/field_mask.proto";
import "google/protobuf/timestamp.proto";

// FolderService manages nested folders that group memos inside a space, or
// among the caller's own memos.
service FolderService {
  // ListFolders lists every folder of a space, or the caller's personal
  // folders when no space is given. The list is flat; clients build the tree
  // from each folder's parent.
  rpc ListFolders(ListFoldersRequest) returns (ListFoldersResponse) {
    option (google.api.http) = {get: "/api/folders"};
    option (google.api.method_signature) = "";
  }

  // CreateFolder creates a folder. A space folder requires active membership
  // of the space; a personal folder belongs to the caller.
  rpc CreateFolder(CreateFolderRequest) returns (Folder) {
    option (google.api.http) = {
      post: "/api/folders"
      body: "folder"
    };
    option (google.api.method_signature) = "folder";
  }

  // UpdateFolder renames, moves, or reorders a folder.
  rpc UpdateFolder(UpdateFolderRequest) returns (Folder) {
    option (google.api.http) = {
      patch: "/api/{folder.name=folders/*}"
      body: "folder"
    };
    option (google.api.method_signature) = "folder,update_mask";
  }

  // DeleteFolder deletes an empty folder. A folder that still holds folders
  // or memos fails with FAILED_PRECONDITION.
  rpc DeleteFolder(DeleteFolderRequest) returns (google.protobuf.Empty) {
    option (google.api.http) = {delete: "/api/{name=folders/*}"};
    option (google.api.method_signature) = "name";
  }
}

message Folder {
  option (google.api.resource) = {
    type: "memos.api/Folder"
    pattern: "folders/{folder}"
    singular: "folder"
    plural: "folders"
  };

  // The resource name of the folder.
  // Format: folders/{folder}
  string name = 1 [(google.api.field_behavior) = IDENTIFIER];

  // Optional. The space the folder belongs to. Unset for a personal folder.
  // Immutable after creation.
  // Format: spaces/{space}
  optional string space = 2 [
    (google.api.field_behavior) = OPTIONAL,
    (google.api.resource_reference) = {type: "memos.api/Space"}
  ];

  // Optional. The parent folder. Unset for a top-level folder.
  // Format: folders/{folder}
  optional string parent = 3 [
    (google.api.field_behavior) = OPTIONAL,
    (google.api.resource_reference) = {type: "memos.api/Folder"}
  ];

  // Required. The folder's title, unique among its siblings.
  string title = 4 [(google.api.field_behavior) = REQUIRED];

  // Optional. The position among siblings; lower comes first.
  int32 sort_order = 5 [(google.api.field_behavior) = OPTIONAL];

  // Output only. When the folder was created.
  google.protobuf.Timestamp create_time = 6 [(google.api.field_behavior) = OUTPUT_ONLY];

  // Output only. When the folder was last updated.
  google.protobuf.Timestamp update_time = 7 [(google.api.field_behavior) = OUTPUT_ONLY];
}

// Request message for FolderService.ListFolders.
message ListFoldersRequest {
  // Optional. The space whose folders to list. Unset lists the caller's
  // personal folders.
  // Format: spaces/{space}
  string space = 1 [
    (google.api.field_behavior) = OPTIONAL,
    (google.api.resource_reference) = {type: "memos.api/Space"}
  ];
}

// Response message for FolderService.ListFolders.
message ListFoldersResponse {
  // The folders, ordered by parent, then sort order, then title.
  repeated Folder folders = 1;
}

// Request message for FolderService.CreateFolder.
message CreateFolderRequest {
  // Required. The folder to create. `space` and `parent` place it.
  Folder folder = 1 [(google.api.field_behavior) = REQUIRED];
}

// Request message for FolderService.UpdateFolder.
message UpdateFolderRequest {
  // Required. The folder to update.
  Folder folder = 1 [(google.api.field_behavior) = REQUIRED];

  // Required. The fields to update. Supported paths: `title`, `parent`
  // (an empty parent moves the folder to the top level), `sort_order`.
  google.protobuf.FieldMask update_mask = 2 [(google.api.field_behavior) = REQUIRED];
}

// Request message for FolderService.DeleteFolder.
message DeleteFolderRequest {
  // Required. The folder to delete.
  // Format: folders/{folder}
  string name = 1 [
    (google.api.field_behavior) = REQUIRED,
    (google.api.resource_reference) = {type: "memos.api/Folder"}
  ];
}
```

若 `space_service.proto` 的 import 列表、option 或注释风格与上面不同（例如不 import `client.proto`），以 `space_service.proto` 为准调整。

- [ ] **Step 2: 给 `Memo` 加 `folder` 字段**

在 `proto/api/memo_service.proto` 的 `message Memo` 中，用当前未被占用的下一个字段号（先 `rg -n "= [0-9]+" proto/api/memo_service.proto` 找出 `Memo` 里最大的字段号）新增：

```proto
  // Optional. The folder that holds the memo. It must belong to the memo's
  // space, or be the creator's personal folder when the memo has no space.
  // Changing the memo's space without naming a folder clears it. Omitted
  // when the viewer cannot see the folder.
  // Format: folders/{folder}
  optional string folder = <N> [
    (google.api.field_behavior) = OPTIONAL,
    (google.api.resource_reference) = {type: "memos.api/Folder"}
  ];
```

并在 `ListMemosRequest.filter` 的注释里，紧跟 `space` 的说明之后加一行：`folder == "folders/x"` 选出文件夹 x 及其所有子孙文件夹中的笔记，`folder == null` 选出未放入文件夹的笔记。

- [ ] **Step 3: 生成并检查**

```powershell
cd F:\AI日常工具\memos\proto
$buf = "$(go env GOPATH)\bin\buf.exe"
& $buf format -w
& $buf generate
& $buf lint
```

Expected: `buf lint` 无输出；`git status` 显示 `proto/gen/api/v1/...folder_service*.go`（实际目录以生成结果为准）、`proto/gen/openapi.yaml`、`web/src/types/proto/api/folder_service_pb.ts` 等新增/变更。

- [ ] **Step 4: 让 Go 编译通过**

在 `server/api/api.go` 的 `APIService` 结构体中，与其他 `apipb.UnimplementedXServiceServer` 并列嵌入 `apipb.UnimplementedFolderServiceServer`（暂不注册 handler，Task 5 注册）。

```powershell
cd F:\AI日常工具\memos
$env:GOPROXY="https://goproxy.cn,direct"
go build ./...
go vet ./server/... ./store/...
cd web; pnpm lint
```

Expected: 全部通过。

- [ ] **Step 5: 提交**

```powershell
cd F:\AI日常工具\memos
git add proto web/src/types/proto server/api/api.go
git commit -m "feat(proto): add FolderService and Memo.folder"
```

---

### Task 2: 文件夹表与存储层 CRUD

**Files:**
- Create: `store/migration/{sqlite,mysql,postgres}/26.12/01__add_folder.sql`
- Modify: `store/migration/{sqlite,mysql,postgres}/LATEST.sql`
- Modify: `store/test/migrator_test.go`（期望版本 `26.12.2`；在 fresh install 检查里加 folder 表与 `memo.folder_id` 的存在性检查，写法仿照现有检查）
- Create: `store/folder.go`
- Modify: `store/driver.go`
- Create: `store/db/sqlite/folder.go`、`store/db/mysql/folder.go`、`store/db/postgres/folder.go`
- Test: `store/test/folder_test.go`

**Interfaces:**
- Produces（`store` 包）：

```go
var (
	ErrFolderNotFound         = errors.New("folder not found")
	ErrFolderPermissionDenied = errors.New("folder permission denied")
	ErrFolderTitleConflict    = errors.New("folder title already used by a sibling")
	ErrFolderInvalidParent    = errors.New("folder parent is invalid")
	ErrFolderNotEmpty         = errors.New("folder is not empty")
)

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

type FindFolder struct {
	ID        *int32
	UID       *string
	IDList    []int32
	// SpaceID with Personal=false lists a space's folders.
	SpaceID   *int32
	// Personal lists folders without a space created by CreatorID.
	Personal  bool
	CreatorID *int32
	// PathPrefix lists a folder's subtree (the folder included).
	PathPrefix *string
}

type UpdateFolder struct {
	ID        int32
	Title     *string
	// ParentID moves the folder; MoveToRoot moves it to the top level.
	ParentID   *int32
	MoveToRoot bool
	SortOrder  *int32
}

type DeleteFolder struct {
	ID int32
}

func (s *Store) CreateFolder(ctx context.Context, create *Folder) (*Folder, error)
func (s *Store) ListFolders(ctx context.Context, find *FindFolder) ([]*Folder, error)
func (s *Store) GetFolder(ctx context.Context, find *FindFolder) (*Folder, error) // nil, nil when absent
func (s *Store) UpdateFolder(ctx context.Context, update *UpdateFolder) (*Folder, error)
func (s *Store) DeleteFolder(ctx context.Context, delete *DeleteFolder) error
```

- Driver 接口新增同名四个方法：`CreateFolder(ctx, *Folder) (*Folder, error)`、`ListFolders(ctx, *FindFolder) ([]*Folder, error)`、`UpdateFolder(ctx, *UpdateFolder) (*Folder, error)`、`DeleteFolder(ctx, *DeleteFolder) error`。
- 权限（谁能改）不在存储层判断，由 Task 5 的服务层判断；存储层只保证结构不变式。

- [ ] **Step 1: 迁移 SQL**

SQLite（`26.12/01__add_folder.sql`，并把同样的 `CREATE TABLE`/索引、`memo.folder_id` 列与索引写进 `LATEST.sql` 对应位置：folder 表放在 `space_member` 之后、`memo` 之前；`memo` 表定义末尾加 `folder_id INTEGER DEFAULT NULL`）：

```sql
CREATE TABLE IF NOT EXISTS folder (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL UNIQUE,
  creator_id INTEGER NOT NULL,
  space_id INTEGER DEFAULT NULL,
  parent_id INTEGER DEFAULT NULL,
  path TEXT NOT NULL DEFAULT '',
  title TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_ts BIGINT NOT NULL DEFAULT (strftime('%s', 'now')),
  updated_ts BIGINT NOT NULL DEFAULT (strftime('%s', 'now'))
);

CREATE INDEX IF NOT EXISTS idx_folder_space_parent ON folder(space_id, parent_id);
CREATE INDEX IF NOT EXISTS idx_folder_creator_space ON folder(creator_id, space_id);
CREATE INDEX IF NOT EXISTS idx_folder_path ON folder(path);

ALTER TABLE memo ADD COLUMN folder_id INTEGER DEFAULT NULL;
CREATE INDEX IF NOT EXISTS idx_memo_folder_id ON memo(folder_id);
```

MySQL：同结构，`id INT NOT NULL AUTO_INCREMENT PRIMARY KEY`、`uid VARCHAR(256) NOT NULL UNIQUE`、`path VARCHAR(1024) NOT NULL DEFAULT ''`、`title TEXT NOT NULL`、时间戳列与 `space`/`memo` 表在 MySQL `LATEST.sql` 中的写法保持一致（照抄其类型与默认值写法）、表名与列名用反引号；`path` 索引用 `` CREATE INDEX `idx_folder_path` ON `folder`(`path`(255)) ``。必须同时兼容 MariaDB（不用 `IF NOT EXISTS` 于 `CREATE INDEX`，若现有 MySQL 迁移没这么用的话；照抄 `26.12/00__add_memo_embedding.sql` 的风格）。

PostgreSQL：`id SERIAL PRIMARY KEY`、`uid TEXT NOT NULL UNIQUE`、其余同 SQLite，时间戳默认值照抄 PostgreSQL `LATEST.sql` 中 `memo` 表的写法。

- [ ] **Step 2: 写失败测试 `store/test/folder_test.go`**

用 `NewTestingStore(ctx, t)`、`ts.CreateUser`、`ts.CreateSpace`（参考 `store/test/space_test.go` 的写法）。覆盖以下用例（每个一个 `t.Run` 或独立 `TestXxx`）：

1. 创建个人根文件夹：`path == "/<id>/"`，`SpaceID == nil`，`ParentID == nil`。
2. 创建子文件夹：`path == parent.Path + "<id>/"`。
3. 子文件夹的 `SpaceID` 与上级不同 → `ErrFolderInvalidParent`；个人文件夹下创建者不同 → `ErrFolderInvalidParent`；上级不存在 → `ErrFolderInvalidParent`。
4. 同一上级下同名 → `ErrFolderTitleConflict`；不同上级同名可以；同名比较区分大小写与否保持“按字节相等”即可。
5. `ListFolders`：`SpaceID` 只返回该空间的；`Personal + CreatorID` 只返回该用户无空间的；`PathPrefix` 返回子树（含自身）；排序为 `parent_id`（NULL 在前）、`sort_order`、`title`、`id`。
6. 重命名：成功；与兄弟重名 → `ErrFolderTitleConflict`。
7. 移动：A/B/C 三层，把 C 移到另一个根 D 下 → C 及其子孙的 `path` 全部以 `D.Path` 开头；`MoveToRoot` → `path == "/<id>/"`；把 A 移到 C（自身子孙）下 → `ErrFolderInvalidParent`；移到自身 → `ErrFolderInvalidParent`；跨空间移动 → `ErrFolderInvalidParent`；移动后在新上级下重名 → `ErrFolderTitleConflict`。
8. 删除：空文件夹成功；有子文件夹 → `ErrFolderNotEmpty`；有笔记（直接用 `ts.CreateMemo` 后通过 Task 3 才有的 `FolderID` 字段放入——本任务中改为直接执行 SQL `UPDATE memo SET folder_id = ? WHERE id = ?` 制造数据，写一个测试辅助函数 `setMemoFolderForTest`，通过 `ts.GetDriver().GetDB()` 或测试包里已有的获取 `*sql.DB` 的方式；若没有此入口，把该子用例放到 Task 3）→ `ErrFolderNotEmpty`；不存在 → `ErrFolderNotFound`。

```powershell
cd F:\AI日常工具\memos
$env:GOPROXY="https://goproxy.cn,direct"; $env:DRIVER="sqlite"
go test ./store/test/... -run TestFolder -count=1
```

Expected: 编译失败（`store.Folder` 未定义）。

- [ ] **Step 3: 实现 `store/folder.go`**

Store 方法做输入校验后转给 driver：`CreateFolder` 要求 `identifier.UIDMatcher` 校验 UID（照抄 `CreateSpace`）、`strings.TrimSpace(Title) != ""`；`UpdateFolder` 至少一个字段，`ParentID` 与 `MoveToRoot` 互斥；`GetFolder` 返回列表第一项，空列表返回 `nil, nil`。

- [ ] **Step 4: 实现三个驱动**

共同逻辑（每个驱动在一个事务内完成；SQLite/PostgreSQL 用 `RETURNING`，MySQL 用 `LastInsertId` + 重新读取，均照抄各自 `space.go` 写法）：

- Create：
  1. 若 `ParentID != nil`：`SELECT id, creator_id, space_id, path FROM folder WHERE id = ?`（MySQL/PG 加 `FOR UPDATE`）；不存在 → `ErrFolderInvalidParent`；`space_id` 不相等（含一方 NULL）→ `ErrFolderInvalidParent`；上级是个人文件夹而 `creator_id` 不同 → `ErrFolderInvalidParent`。
  2. 兄弟重名检查：`SELECT 1 FROM folder WHERE title = ? AND parent_id IS ? / = ? AND (space_id = ? | space_id IS NULL AND creator_id = ?)`，存在 → `ErrFolderTitleConflict`。根层的“兄弟”= 同一空间的根层，或同一用户的个人根层。
  3. 先插入 `path = ''`，拿到 id 后 `UPDATE folder SET path = ? WHERE id = ?`，`path = parentPath + id + "/"`（无上级时 `"/" + id + "/"`）。
- Update：
  - 重命名：兄弟重名检查（排除自身）。
  - 移动：读自身与新上级；新上级为自身或 `newParent.path` 以 `self.path` 开头 → `ErrFolderInvalidParent`；空间/创建者规则同 Create；在新上级下做重名检查；`UPDATE folder SET path = ? || substr(path, ?) WHERE path LIKE ?`（MySQL 用 `CONCAT(?, SUBSTRING(path, ?))`，PostgreSQL 用 `? || substr(path, ?)`），参数为新前缀、`len(oldPath)+1`、`oldPath || '%'`；再更新自身 `parent_id`。
  - 每次更新都写 `updated_ts`（照抄 space/memo 的更新时间写法）。
- Delete：`SELECT 1 FROM folder WHERE parent_id = ? LIMIT 1` 或 `SELECT 1 FROM memo WHERE folder_id = ? LIMIT 1` 命中 → `ErrFolderNotEmpty`；`DELETE FROM folder WHERE id = ?` 影响 0 行 → `ErrFolderNotFound`。
- List：`where/args` 逐个追加（PostgreSQL 用 `placeholder(n)`），`PathPrefix` 用 `path LIKE ?` 且参数为 `prefix + "%"`；`ORDER BY parent_id IS NOT NULL, parent_id, sort_order, title, id`（PostgreSQL 用 `parent_id NULLS FIRST`）。

- [ ] **Step 5: 运行测试**

```powershell
$env:DRIVER="sqlite"
go test ./store/test/... -run "TestFolder|TestFreshInstall|TestMigration" -count=1
go test ./store/... -run TestMigrationVersionsMatchAcrossDrivers -count=1
go vet ./store/...
```

Expected: PASS。

- [ ] **Step 6: 提交**

```powershell
git add store
git commit -m "feat(store): add nested folders"
```

---

### Task 3: 笔记的 `folder_id` 与级联

**Files:**
- Modify: `store/memo.go`（`Memo.FolderID *int32`；`UpdateMemo.FolderID *int32`、`ClearFolder bool`；`MemoWriteSnapshot` 增加目标文件夹状态；`ValidateMemoWriteSnapshot` 加规则）
- Modify: 三驱动 `memo.go`（insert 字段、`ListMemos`/`ListMemoIDs` SELECT 与 Scan）、`memo_attachment.go`（`applyMemoUpdate`）、`memo_policy.go`（快照读取目标文件夹）
- Modify: 三驱动 `space_delete.go`（删除空间时 `DELETE FROM folder WHERE space_id = ?`，放在删除 memo 之后、删除 space 之前）、`user_delete.go`（删除用户时 `DELETE FROM folder WHERE creator_id = ? AND space_id IS NULL`；空间文件夹不随创建者删除，保持不变）
- Test: `store/test/memo_folder_test.go`

**Interfaces:**
- Consumes: Task 2 的 `store.Folder`、`ErrFolderInvalidParent`。
- Produces: `store.ErrMemoFolderInvalid = errors.New("memo folder does not match the memo's space or creator")`；`Memo.FolderID`；`UpdateMemo.FolderID`、`UpdateMemo.ClearFolder`。

- [ ] **Step 1: 写失败测试 `store/test/memo_folder_test.go`**

1. 创建笔记时带 `FolderID`（个人笔记 + 自己的个人文件夹）→ 读回 `FolderID` 相同。
2. 个人笔记放进别人的个人文件夹 → `ErrMemoFolderInvalid`；个人笔记放进空间文件夹 → `ErrMemoFolderInvalid`；空间 S 的笔记放进空间 T 的文件夹 → `ErrMemoFolderInvalid`；空间 S 的笔记放进 S 的文件夹（创建者是 S 的成员，文件夹由另一成员创建）→ 成功。
3. 更新 `FolderID` 成功；`ClearFolder` 后为 nil。
4. 笔记换空间（`SpaceID` 变化）且未指定 `FolderID` → 结果 `FolderID == nil`；换空间并同时指定目标空间的文件夹 → 成功并保留。
5. 移出空间（`ClearSpace`）→ `FolderID` 清空。
6. Task 2 遗留：有笔记的文件夹删除 → `ErrFolderNotEmpty`。
7. 删除空间后，该空间的文件夹全部不存在；删除用户后，其个人文件夹不存在，其创建的空间文件夹仍存在。

```powershell
$env:DRIVER="sqlite"; go test ./store/test/... -run TestMemoFolder -count=1
```

Expected: FAIL（字段未定义）。

- [ ] **Step 2: 实现**

- 规则放在 `ValidateMemoWriteSnapshot`（与空间放置规则同处），快照由各驱动 `memo_policy.go` 读取：目标文件夹的 `space_id`、`creator_id` 是否存在。计算结果空间 `resultSpaceID` 后：若最终 `folder_id` 非空，则文件夹必须存在，且 `folder.space_id == resultSpaceID`（都为 NULL 时要求 `folder.creator_id == memo.creator_id`），否则 `ErrMemoFolderInvalid`。
- 空间变化且 `update.FolderID == nil && !update.ClearFolder` 时，在 `applyMemoUpdate` 里追加 `folder_id = NULL`（三驱动）。
- 创建路径（`insertXMemo` 与 `validateXMemoCreate`）同样校验。
- `ListMemos` SELECT 加 `memo.folder_id`，Scan 到 `&memo.FolderID`（三驱动，包括 MySQL `insertMySQLMemo` 的显式列清单）。

- [ ] **Step 3: 运行**

```powershell
$env:DRIVER="sqlite"
go test ./store/test/... -count=1
go vet ./store/...
```

Expected: 全部 PASS（整个 store 测试包，确认未破坏已有 memo/space 测试）。

- [ ] **Step 4: 提交**

```powershell
git add store
git commit -m "feat(store): place memos in folders"
```

---

### Task 4: 过滤语言 `folder` 字段

**Files:**
- Modify: `filter/schema.go`（`Field` 新增 `MatchExpressions map[DialectName]string`；memo schema 新增 `folder` 字段；CEL 环境 `cel.Variable("folder", cel.DynType)`）
- Modify: `filter/render.go`（`renderScalarComparison` 支持 `MatchExpressions`）
- Modify: 三驱动 `ListMemos`/`ListMemoIDs` 无需 JOIN（子查询自带）
- Modify: `filter/README.md`
- Test: `filter/*_test.go`（照现有渲染测试的写法）、`store/test/memo_filter_test.go`（新增子树用例）

**Interfaces:**
- Produces: 过滤表达式 `folder == "folders/<uid>"`（子树）、`folder == null`、`!(folder == "folders/<uid>")`（保留 NULL 行）。

- [ ] **Step 1: 写失败测试**

`filter` 包渲染测试：三方言下 `folder == "folders/abc"` 渲染出的 SQL 包含 `folder_id IN (SELECT` 且参数为 `"folders/abc"`；`folder == null` 渲染为 `` `memo`.`folder_id` IS NULL ``（各方言写法）；取反时包 `COALESCE(..., FALSE)` 语义正确。

`store/test/memo_filter_test.go`：建 A/B（B 是 A 的子）与 C，笔记 m1∈A、m2∈B、m3∈C、m4 无文件夹：
- `folder == "folders/<A>"` → {m1, m2}
- `folder == "folders/<B>"` → {m2}
- `folder == null` → {m4}
- `!(folder == "folders/<A>")` → {m3, m4}

- [ ] **Step 2: 实现**

`folder` 字段：

```go
"folder": {
	Name:   "folder",
	Kind:   FieldKindScalar,
	Type:   FieldTypeString,
	Column: Column{Table: "memo", Name: "folder_id"},
	MatchExpressions: map[DialectName]string{
		DialectSQLite:   "%[1]s IN (SELECT descendant.id FROM folder AS descendant JOIN folder AS ancestor ON descendant.path LIKE (ancestor.path || '%%') WHERE ('folders/' || ancestor.uid) = %[2]s)",
		DialectMySQL:    "%[1]s IN (SELECT descendant.id FROM folder AS descendant JOIN folder AS ancestor ON descendant.path LIKE CONCAT(ancestor.path, '%%') WHERE CONCAT('folders/', ancestor.uid) = %[2]s)",
		DialectPostgres: "%[1]s IN (SELECT descendant.id FROM folder AS descendant JOIN folder AS ancestor ON descendant.path LIKE (ancestor.path || '%%') WHERE ('folders/' || ancestor.uid) = %[2]s)",
	},
	AllowedComparisonOps: map[ComparisonOperator]bool{CompareEq: true},
	Nullable:             true,
},
```

`renderScalarComparison`：字面量为 `nil` 时沿用现有 `IS NULL` 逻辑（列为 `memo.folder_id`）；否则若 `field.MatchExpressions[dialect]` 非空，`placeholder := r.addArg(value)`，结果为 `nullSafe(field, fmt.Sprintf(expr, qualifiedColumn, placeholder))`；只允许 `==`（`!=` 由 CEL 取反表达）。若 MySQL 表名需要反引号，照 `space` 字段 MySQL 表达式的引用风格调整。

`filter/README.md`：在字段说明处加 `folder`，并在 Nullable 一节说明它取反时保留未放入文件夹的笔记。

- [ ] **Step 3: 运行**

```powershell
go test -race ./filter/... -count=1
$env:DRIVER="sqlite"; go test ./store/test/... -run "TestMemoFilter" -count=1
```

Expected: PASS。

- [ ] **Step 4: 提交**

```powershell
git add filter store/test
git commit -m "feat(filter): select memos in a folder subtree"
```

---

### Task 5: FolderService 服务端

**Files:**
- Create: `server/api/folder_service.go`、`server/api/folder_service_converters.go`
- Modify: `server/api/resource_name.go`（`FolderNamePrefix = "folders/"`、`ExtractFolderUIDFromName`、`ValidateAndGenerateFolderUID` 用 `ValidateAndGenerateUID` 即 shortuuid）
- Modify: `server/api/api.go`（`RegisterFolderServiceHandlerServer`）、`server/api/connect_handler.go`（`apiconnect.NewFolderServiceHandler`）、`server/api/connect_services.go`（4 个适配函数）
- Modify: `server/api/gateway_route_resolver_test.go`、`server/api/acl_config_test.go`（受保护方法列表）
- Test: `server/api/folder_service_test.go`

**Interfaces:**
- Consumes: Task 1 的 `apipb` 类型；Task 2 的 Store 方法与错误。
- Produces: `func (s *APIService) ListFolders/CreateFolder/UpdateFolder/DeleteFolder`；`convertFolderFromStore(folder *store.Folder, spaceUID string, parentUID string) *apipb.Folder`；`(s *APIService) resolveFolderForUser(ctx, name string, user *store.User) (*store.Folder, error)`（不可见 → `NotFound`）。

- [ ] **Step 1: 写失败测试 `server/api/folder_service_test.go`**

用 `newIntegrationService(t)`、`userCtx`、`createSpaceTestUser`、`inviteAndAcceptSpaceTestUser`（见 `space_service_test.go`、`sse_service_test.go`）。权限矩阵：

1. 未登录调用任一方法 → `Unauthenticated`。
2. 个人文件夹：创建者可增删改查；他人 `List`（空 space）看不到；他人 `Update/Delete` → `NotFound`。
3. 空间文件夹：成员 A 创建，成员 B 可重命名、移动、删除；非成员 `List(space)` → `NotFound`（与 space 服务一致，不泄露存在性）；非成员 `Create`（space=S）→ `NotFound`；被邀请但未接受的用户同非成员。
4. 删除非空 → `FailedPrecondition`；同级重名 → `InvalidArgument`；移动到子孙 → `InvalidArgument`；`update_mask` 含不支持的路径或为空 → `InvalidArgument`；`title` 为空 → `InvalidArgument`。
5. `Create` 时 `parent` 属于另一空间 → `InvalidArgument`。
6. 返回值：`name`、`space`、`parent`、`title`、`sort_order`、`create_time`、`update_time` 正确。

```powershell
go test -race ./server/api/ -run TestFolderService -count=1
```

Expected: FAIL。

- [ ] **Step 2: 实现**

- 照 `space_service.go` 的结构：`requireCurrentSpaceUser` 取用户；空间文件夹用 `resolveMemberSpace` 校验成员；个人文件夹校验 `folder.CreatorID == user.ID`。
- `mapFolderMutationError(err)`：`ErrFolderNotFound` → NotFound；`ErrFolderTitleConflict`、`ErrFolderInvalidParent` → InvalidArgument；`ErrFolderNotEmpty` → FailedPrecondition；其余 Internal（照 `mapSpaceMutationError`）。
- 输出时需要 space UID 与 parent UID：在 `ListFolders` 中一次取出全部文件夹后用 map 解析 parent UID；单个返回时按需查 parent。
- 变更后若存在 SSE 广播机制（`s.SSEHub.publishSpaceChanged` 一类），不新增广播（YAGNI）；前端通过 React Query 失效刷新。
- 注册 4 处（见 File Structure）并更新两个测试列表。

- [ ] **Step 3: 运行**

```powershell
go test -race ./server/api/... -count=1
go build ./...
```

Expected: PASS。

- [ ] **Step 4: 提交**

```powershell
git add server
git commit -m "feat(api): add FolderService"
```

---

### Task 6: 笔记接口的文件夹放置

**Files:**
- Modify: `server/api/memo_create_helpers.go`（创建时解析 `input.Folder`）
- Modify: `server/api/memo_service.go`（更新时 mask 含 `folder`：空值 → `ClearFolder`，否则解析）
- Modify: `server/api/memo_access.go`（`resolveFolderForMemoPlacement`；`mapMemoWriteError` 增加 `ErrMemoFolderInvalid` → `InvalidArgument`）
- Modify: `server/api/memo_service_converter.go`（输出 `folder`：仅当查看者能看到该文件夹——空间文件夹要求查看者是该空间 ACTIVE 成员或实例管理员，个人文件夹要求查看者是文件夹创建者——且放置有效）
- Test: `server/api/test/memo_folder_test.go`

**Interfaces:**
- Consumes: Task 3 的 `Memo.FolderID`、`UpdateMemo.FolderID/ClearFolder`、`ErrMemoFolderInvalid`；Task 5 的 `ExtractFolderUIDFromName`、`convert...`。

- [ ] **Step 1: 写失败测试**（`server/api/test/`，用 `NewTestService`、`CreateRegularUser`、`InviteAndAcceptSpaceMember`、`CreateUserContext`）

1. 创建个人笔记时带自己的个人文件夹 → 返回的 `memo.folder` 等于该文件夹名。
2. 创建笔记带别人的个人文件夹 → `NotFound`（看不到的文件夹按不存在处理）。
3. 空间笔记放入同空间文件夹成功；放入其他空间文件夹 → `InvalidArgument`。
4. `UpdateMemo` mask `folder` 设置与清空；mask `space` 换空间不带 `folder` → 返回无 `folder`。
5. PUBLIC 笔记放在作者个人文件夹，其他用户读取 → 返回中没有 `folder` 字段；作者读取有。
6. `ListMemos` filter `folder == "folders/<A>"` 返回子树笔记（端到端）。

```powershell
go test -race ./server/api/test/ -run TestMemoFolder -count=1
```

Expected: FAIL。

- [ ] **Step 2: 实现**（仿照 `space` 在相同文件中的处理，名字解析失败 → `InvalidArgument`）

- [ ] **Step 3: 运行**

```powershell
go test -race ./server/... ./core/... -count=1
```

Expected: PASS。

- [ ] **Step 4: 提交**

```powershell
git add server
git commit -m "feat(api): place memos in folders"
```

---

### Task 7: 前端数据层与侧边栏文件夹树

**Files:**
- Modify: `web/src/connect.ts`（`folderServiceClient`）
- Create: `web/src/hooks/useFolderQueries.ts`
- Create: `web/src/lib/folder-tree.ts`
- Create: `web/src/components/AppSidebar/FoldersSection.tsx`、`FolderTreeRow.tsx`、`FolderDialogs.tsx`
- Modify: `web/src/components/AppSidebar/AppSidebar.tsx`（在 `ViewsSection` 与 `TagsSection` 之间挂载 `FoldersSection`，仅登录用户）
- Modify: `web/src/contexts/MemoFilterContext.tsx`（`FilterFactor` 加 `"folder"`）、`web/src/hooks/useMemoFilters.ts`（`folder` → `` `folder == ${JSON.stringify(value)}` ``）
- Create: `web/src/components/FolderBreadcrumb.tsx`，并在列表页（`Home` 及空间页所用的同一列表头部位置，找 `PagedMemoList` 的上层页面）显示
- Modify: 47 个 locale 文件（`folder.*`）
- Test: `web/tests/folder-tree.test.ts`、`web/tests/folder-queries.test.tsx`、`web/tests/folders-section.test.tsx`、`web/tests/memo-filters-folder.test.ts`

**Interfaces:**
- Produces：

```ts
// lib/folder-tree.ts
export interface FolderNode { folder: Folder; children: FolderNode[]; depth: number }
export const buildFolderTree: (folders: readonly Folder[]) => FolderNode[];
export const folderPath: (folders: readonly Folder[], name: string) => Folder[]; // root → self
export const isDescendantOrSelf: (folders: readonly Folder[], ancestorName: string, name: string) => boolean;

// hooks/useFolderQueries.ts
export const folderKeys: { all: readonly ["folders"]; list: (scope: string) => readonly ["folders", "list", string] };
export const useFolders: (space?: string) => UseQueryResult<Folder[]>;          // scope key: space ?? "personal"
export const useCreateFolder: () => UseMutationResult<Folder, Error, { space?: string; parent?: string; title: string }>;
export const useUpdateFolder: () => UseMutationResult<Folder, Error, { folder: Folder; updateMask: string[] }>;
export const useDeleteFolder: () => UseMutationResult<void, Error, { name: string; space?: string }>;
```

- 文案 key（en / zh-Hans）：`folder.folders` Folders / 文件夹；`folder.create` New folder / 新建文件夹；`folder.create-child` New subfolder / 新建子文件夹；`folder.rename` Rename / 重命名；`folder.move` Move… / 移动到…；`folder.move-to-root` Top level / 顶层；`folder.delete` Delete / 删除；`folder.delete-confirm` Delete folder "{{title}}"? / 删除文件夹“{{title}}”？；`folder.not-empty` Empty the folder first / 请先清空文件夹；`folder.title-placeholder` Folder name / 文件夹名称；`folder.title-conflict` A folder with this name already exists here / 此处已有同名文件夹；`folder.empty` No folders yet / 还没有文件夹；`folder.all-memos` All memos / 全部笔记；`folder.none` No folder / 不放入文件夹；`folder.move-memo` Move to folder / 移动到文件夹；`folder.loading` Loading folders / 正在加载文件夹。`zh-Hant` 用对应繁体。

- [ ] **Step 1: 纯函数测试与实现 `lib/folder-tree.ts`**（排序：`sortOrder`、`title`、`name`；孤儿节点挂到根层）
- [ ] **Step 2: `useFolderQueries` 测试与实现**（参照 `web/tests/space-queries.test.tsx` 的 mock 方式；mutation 成功后 `invalidateQueries(folderKeys.list(scope))`，删除/移动后同时失效 `memoKeys.all`）
- [ ] **Step 3: 筛选因子**：`folder` 因子测试（`buildMemoFilter` 输出）与实现；`FolderBreadcrumb` 根据当前 `folder` 因子显示 `全部笔记 / A / B`，点击某级替换因子，点击“全部笔记”移除因子。
- [ ] **Step 4: `FoldersSection`**：
  - 当前范围：`useSpaceContext().selectedSpaceName`（有则空间文件夹，无则个人文件夹）。
  - 区头 `SidebarSectionHeader` + 新建按钮；树行沿用 `SidebarRow` 的样式与缩进（参照 `TagTree`），展开状态存 localStorage（key `folder-tree-expanded`）。
  - 点击行 → `addFilter({ factor: "folder", value: folder.name })`（先移除已有 `folder` 因子）；当前选中行高亮。
  - 行菜单：新建子文件夹 / 重命名 / 移动到… / 删除；对话框在 `FolderDialogs.tsx`（新建/重命名共用标题输入对话框；移动用 Task 8 的 `FolderPicker`，若 Task 8 尚未完成，本任务先实现一个最小的 `FolderPicker` 并在 Task 8 复用）。
  - 错误：`FailedPrecondition` → `showErrorToast(t("folder.not-empty"))`；`InvalidArgument` 且为重名 → `t("folder.title-conflict")`；其他 `handleError`。
  - 组件测试：渲染树、点击加筛选、删除非空提示。
- [ ] **Step 5: 文案补齐 47 个文件**（沿用编辑器视图切换时的 Node 脚本方式：解析 JSON、在合适位置插入 `folder` 对象、`JSON.stringify(data, null, 2) + "\n"`，验证 `git diff --stat` 只有新增）
- [ ] **Step 6: 运行**

```powershell
cd F:\AI日常工具\memos\web
pnpm lint
pnpm vitest run tests/folder-tree.test.ts tests/folder-queries.test.tsx tests/folders-section.test.tsx tests/memo-filters-folder.test.ts tests/locale-resources.test.ts
```

Expected: PASS。

- [ ] **Step 7: 提交**

```powershell
git add web
git commit -m "feat(web): browse memos by folder from the sidebar"
```

---

### Task 8: 编辑器与笔记卡片上的文件夹操作

**Files:**
- Create/Modify: `web/src/components/FolderPicker.tsx`（树形选择，可选“不放入文件夹”；按空间范围只列出匹配的文件夹；禁用不可选项，如移动文件夹时的自身与子孙）
- Modify: `web/src/components/MemoEditor/**`：
  - 编辑器状态 `metadata.folder?: string`（仿照 `metadata.space`/`location`）；保存时创建/更新请求带 `folder`（更新时 mask 加 `folder`）。
  - “＋”菜单新增“移动到文件夹”项（不受预览锁定影响），打开 `FolderPicker`；所选文件夹以小标签显示在 `EditorMetadata` 中（可移除）。
  - 空间变化时清空 `metadata.folder`。
  - 默认文件夹：当前列表有 `folder` 筛选因子、且是新建顶层笔记时，`metadata.folder` 默认取该文件夹（仅当它与编辑器目标空间匹配）。
  - 编辑已有笔记时从 `memo.folder` 初始化。
- Create: `web/src/components/MemoView/components/MemoFolderBadge.tsx`（显示 `A / B`，点击设置 `folder` 筛选因子；参照 `MemoSpaceBadge.tsx`）
- Modify: `MemoActionMenu`（新增“移动到文件夹”，作者可用，调用 `updateMemo` mask `folder`）
- Modify: `web/src/components/MemoEditor/README.md`（文件夹元数据）
- Test: `web/tests/folder-picker.test.tsx`、`web/tests/memo-editor-folder.test.tsx`、`web/tests/memo-folder-badge.test.tsx`

- [ ] **Step 1: `FolderPicker` 测试与实现**
- [ ] **Step 2: 编辑器文件夹元数据：测试（保存请求带 `folder`、换空间清空、默认文件夹）与实现**
- [ ] **Step 3: 卡片徽章与“移动到文件夹”：测试与实现**
- [ ] **Step 4: 运行 `pnpm lint` 与相关测试；提交**

```powershell
git add web
git commit -m "feat(web): file memos into folders from the editor and memo menu"
```

---

### Task 9: 侧边栏拖拽

**Files:**
- Modify: `web/src/components/AppSidebar/FoldersSection.tsx`、`FolderTreeRow.tsx`
- Create: `web/src/lib/folder-drop.ts`（纯函数：给定拖拽源、目标行、落点区域（上/中/下），算出 `{ parent?: string; sortOrder: number } | null`；落到自身或子孙返回 `null`）
- Test: `web/tests/folder-drop.test.ts`

**Interfaces:**
- Consumes: `buildFolderTree`、`isDescendantOrSelf`、`useUpdateFolder`。

- [ ] **Step 1: `folder-drop.ts` 测试与实现**：落在行中部 = 移入成为最后一个子节点（`sortOrder = max(children) + 1`）；落在行上/下 1/4 = 成为兄弟，插到其前/后（`sortOrder` 取相邻两者之间；若相等，则把该层兄弟按新顺序重新编号为 0,1,2… 并返回需要更新的列表 `updates: { name; sortOrder; parent? }[]`）。
- [ ] **Step 2: 在树行上用原生 HTML5 拖拽（`draggable`、`onDragOver`、`onDrop`）实现，显示插入线/高亮；只有 `FolderTreeRow` 处理拖拽，键盘用户继续用“移动到…”。仓库若已有拖拽工具（`rg -n "onDragStart|dnd" web/src`），优先沿用。**
- [ ] **Step 3: 运行 `pnpm lint` 与测试；提交**

```powershell
git add web
git commit -m "feat(web): drag folders to move and reorder them"
```

---

### Task 10: 文档与整体验证

**Files:**
- Create: `docs/design/folders.md`（状态、目标、数据模型、权限、过滤、非目标；参照 `docs/design/multi-spaces.md` 的结构）
- Modify: `docs/design/multi-spaces.md`：只在 `## Amendments` 追加一条，说明文件夹作为空间内部的归类工具引入，空间本身仍扁平、非文件夹，并链接 `folders.md`
- Modify: `server/mcp/README.md` 与 `server/mcp/catalog.go`：不开放（不改），在 `folders.md` 中注明 MCP 暂不支持

- [ ] **Step 1: 写文档并提交**

```powershell
git add docs
git commit -m "docs: describe nested folders"
```

- [ ] **Step 2: 全量检查**

```powershell
cd F:\AI日常工具\memos
$env:GOPROXY="https://goproxy.cn,direct"; $env:DRIVER="sqlite"
go build ./...
go vet ./...
go test -race ./server/... ./core/... -count=1
go test ./store/... -count=1
go test -race ./filter/... -count=1
cd proto; & "$(go env GOPATH)\bin\buf.exe" lint; cd ..
cd web; pnpm lint; pnpm test
```

Expected: 全部通过（`web` 中 `type-roles`、`icon-sizes` 两个测试文件的 4 个 Windows 路径失败为已知问题）。`golangci-lint` 本机未安装，跳过并在汇报中说明。

- [ ] **Step 3: 浏览器验证**（重启后端以执行迁移：`go run -buildvcs=true ./cmd/memos --port 8081 --data $env:TEMP\memos-dev-data`；前端 `pnpm dev`）
  1. 个人范围：新建 A、A 下新建 B、新建 C；重命名；同名提示；拖拽 C 到 A 下、拖回顶层、调整顺序。
  2. 新建笔记放入 B；在 A 的筛选下能看到它（子树）；面包屑 `全部笔记 / A / B` 可逐级返回。
  3. 在 B 的筛选下新建笔记，默认放入 B。
  4. 卡片徽章显示 `A / B`，“移动到文件夹”可改到 C。
  5. 删除非空的 A → 提示“请先清空文件夹”；清空后可删除。
  6. 创建一个空间，切到该空间：文件夹区为空间文件夹；第二个成员能看到并重命名。
  7. 笔记从个人移到空间（编辑器里换空间）→ 文件夹被清空。
  8. 手机宽度 360px：侧边栏抽屉中文件夹树可用，编辑器工具栏不溢出。
