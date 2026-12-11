# 多级文件夹设计

## 目标

在不改变“空间（Space）”语义的前提下，让每个空间内部、以及每个用户的个人笔记，都可以建立多级文件夹来归类笔记。

## 已确认的需求

- 空间保持扁平，不嵌套；文件夹是空间内部的归类工具。
- 一条笔记最多放在一个文件夹里，也可以不放。
- 空间内所有 ACTIVE 成员都可以创建、重命名、移动、删除该空间的文件夹。
- 个人文件夹（不属于任何空间）只有创建者本人可见、可管理。
- 打开一个文件夹时，列出该文件夹及其所有子孙文件夹中的笔记。
- 只能删除空文件夹（没有子文件夹、也没有笔记），否则提示先清空。
- 层级深度不限制。

## 非目标

- 一条笔记同时放进多个文件夹。
- 文件夹级别的独立权限、分享链接。
- 改变空间本身的嵌套能力或成员模型。

## 数据模型

新增 `folder` 表（SQLite / MySQL / Postgres 三套 `LATEST.sql` 与增量迁移都要加）：

| 列 | 说明 |
| --- | --- |
| `id` | 自增主键 |
| `uid` | 唯一标识，对外资源名 `folders/{uid}` |
| `creator_id` | 创建者 |
| `space_id` | 所属空间；为 NULL 表示个人文件夹 |
| `parent_id` | 上级文件夹；为 NULL 表示根层 |
| `path` | 物化路径，形如 `/3/17/42/`（祖先 id 链 + 自身 id），用于子树查询 |
| `title` | 名称，非空 |
| `sort_order` | 同级排序，整数 |
| `created_ts` / `updated_ts` | 时间戳 |

索引：`(space_id, parent_id)`、`(creator_id, space_id)`、`path`。

`memo` 表新增 `folder_id INTEGER DEFAULT NULL`，并加索引。

约束（在 store 层事务内校验，三种数据库行为一致）：

- 子文件夹的 `space_id` 必须与上级相同；个人文件夹的子文件夹必须同属一个创建者。
- 同一上级下的 `title` 不能重复。
- 移动文件夹时，新上级不能是自身或自身的子孙；移动后在同一事务内批量改写整棵子树的 `path`。
- 笔记的 `folder_id` 必须与笔记的 `space_id` 匹配：
  - 笔记在空间 S 中，文件夹必须属于 S；
  - 笔记不在任何空间中，文件夹必须是笔记创建者的个人文件夹。
- 笔记换空间（或移出空间）时，`folder_id` 自动清空。
- 删除空间时，连同删除该空间下的所有文件夹；删除用户时，删除其个人文件夹。

## API（proto）

新增 `proto/api/folder_service.proto`，资源 `Folder`：

- `name`：`folders/{folder}`
- `space`：可选，`spaces/{space}`
- `parent`：可选，`folders/{folder}`
- `title`
- `sort_order`
- `create_time` / `update_time`（只读）

RPC：

- `ListFolders(space)`：返回某空间的全部文件夹（扁平列表，前端组树）；`space` 为空时返回调用者的个人文件夹。
- `CreateFolder(folder)`
- `UpdateFolder(folder, update_mask)`：支持 `title`、`parent`（移动）、`sort_order`。
- `DeleteFolder(name)`：有子文件夹或笔记时返回 `FAILED_PRECONDITION`。

权限：空间文件夹要求调用者是该空间的 ACTIVE 成员；个人文件夹要求调用者是创建者。

`Memo` 消息新增 `optional string folder`（`folders/{folder}`），创建与更新笔记时可设置，校验规则同上文约束。

筛选：memo 过滤语言新增 `folder` 字段，支持：

- `folder == "folders/x"`：x 及其所有子孙文件夹中的笔记，SQL 渲染为
  `memo.folder_id IN (SELECT f.id FROM folder f JOIN folder t ON f.path LIKE t.path || '%' WHERE t.uid = ?)`（MySQL 用 `CONCAT`）。
- `folder == null`：未放入任何文件夹的笔记。
- 与 `space` 一样标记为 Nullable，取反时保留 NULL 行。

## 前端

- 侧边栏：在当前空间（或“主页”个人范围）下方新增“文件夹”区，显示可折叠的文件夹树，样式沿用现有侧边栏行（`PlaceRow` / 标签树的缩进风格）。
  - 区头有“新建文件夹”按钮；每个节点的更多菜单提供“新建子文件夹 / 重命名 / 移动 / 删除”。
  - 支持拖拽调整层级与同级顺序（拖到节点上 = 移入，拖到节点间 = 排序）。
  - 删除非空文件夹时提示“请先清空文件夹”。
  - 展开状态存在 localStorage。
- 选中文件夹：在当前列表路径上附加 `?folder={uid}`，列表请求附加 `folder == "folders/{uid}"` 过滤；页面标题区显示面包屑路径，可逐级返回。
- 编辑器：“＋”菜单新增“移动到文件夹”，打开树形选择器（只列出与当前空间匹配的文件夹），所选文件夹以可移除的小标签显示在编辑器元数据区（不放在工具栏上，避免手机宽度下工具栏溢出）；在某文件夹视图中新建笔记时，默认放入该文件夹。
- 笔记卡片：显示所在文件夹路径徽章（仅当查看者能读到该文件夹时），点击跳转到文件夹视图；卡片菜单提供“移动到文件夹”。
- 数据获取：新增 `useFolderQueries`（React Query），空间切换时按空间缓存。
- 文案：`zh-Hans` 与 `en` 补齐 `folder.*` 词条。

## 错误处理

- 违反约束统一返回 `INVALID_ARGUMENT`（如跨空间放置、循环移动、同级重名）或 `FAILED_PRECONDITION`（删除非空文件夹），前端以 toast 展示对应中文提示。
- 并发：文件夹移动与删除在事务内对受影响行加锁（沿用现有 space 删除的加锁写法），避免同时移动导致 `path` 不一致。

## 测试

- store 层：三种数据库下的文件夹 CRUD、移动后 `path` 改写、循环移动拒绝、删除非空拒绝、笔记跨空间放置拒绝、笔记换空间自动清空 `folder_id`、删除空间级联删除文件夹。
- filter 层：`folder == "..."` 包含子孙、`folder == null`、取反保留 NULL 行。
- API 层：成员 / 非成员 / 个人文件夹的权限矩阵。
- 前端：`pnpm lint` 与类型检查通过；在浏览器中手动走一遍建树、拖拽、筛选、删除流程。

## 对上游合并的影响

改动涉及 `memo` 表、memo proto、`SpaceSwitcher` 侧边栏与编辑器，后续合并 usememos/memos 上游时这些位置可能产生冲突。新增逻辑尽量放在独立文件（`store/folder.go`、`server/api/folder_service.go`、`web/src/components/Folder*`）以减少冲突面。
