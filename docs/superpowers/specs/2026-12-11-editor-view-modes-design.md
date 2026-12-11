# 编辑器预览 / 原文切换设计

## 目标

在笔记编辑器上提供显眼的视图切换，让用户在编辑 Markdown 时可以随时查看原文、查看最终渲染效果，或左右分栏对照，同时保留现有的实时预览编辑体验。

## 现状

- 编辑器基于 `@usememos/editor`，有两种模式：
  - `rich`：实时预览编辑（默认），输入即渲染。
  - `source`：带语法高亮的 Markdown 原文编辑。
- 两种模式的切换入口藏在工具栏“＋”菜单底部（`edit/Toolbar/InsertMenu.tsx`）和“设置 → 编辑器”，偏好存在账号的 `userEditorSetting.sourceMode`，跨设备同步（`hooks/useSourceMode.ts`）。
- 没有只读预览，也没有分栏。

## 已确认的需求

编辑器提供四档切换：

| 模式 | 说明 | 可编辑 |
| --- | --- | --- |
| 实时预览 | 现有 `rich` 模式，不变 | 是 |
| 原文 | 现有 `source` 模式，不变 | 是 |
| 分栏 | 左侧原文编辑，右侧只读渲染预览，滚动同步 | 左侧可编辑 |
| 预览 | 只读渲染，效果与发布后的笔记卡片一致 | 否 |

记忆规则：

- “实时预览”和“原文”仍写入账号偏好 `sourceMode`，行为与现在一致。
- “分栏”和“预览”只对当前这次编辑有效；下次打开编辑器回到账号偏好对应的模式（实时预览或原文）。

## 非目标

- 不改动 `@usememos/editor` 包本身。
- 不做逐行精确的滚动对齐（见下文“滚动同步”）。
- 不改变笔记查看态（非编辑状态）的渲染。

## 交互

- 工具栏左侧（`InsertMenu`、`AudienceMenu` 之后）新增一个紧凑的分段切换控件，四个图标按钮，悬停显示中文提示：
  - 实时预览：`PencilLine`
  - 原文：`CodeXml`
  - 分栏：`Columns2`
  - 预览：`Eye`
- “＋”菜单里原有的“Markdown 模式”勾选项保留，与分段控件联动（勾选 = 原文，取消 = 实时预览），设置页开关不变。
- 快捷键：`Ctrl/Cmd + Alt + P` 在“当前编辑模式”和“预览”之间来回切换（不用 `Ctrl+Shift+P`，它在 Firefox 中打开隐私窗口且无法被网页拦截）。
- 预览模式下：
  - 正文区域不可编辑；插入菜单中会改动正文的动作（插入图片、表格等）禁用；可见性、空间、文件夹、附件等元数据仍可修改；“保存”按钮可用。
  - 预览中的任务列表复选框只读，避免误改正文。
- 分栏模式：
  - 聚焦模式下处于分栏时，聚焦框加宽（`max-w-6xl`，约 1152px），让左右两栏都有足够宽度；退出分栏恢复原宽度。
  - 仅在编辑区宽度不小于 560px 时可选；更窄时该按钮禁用并提示“屏幕太窄，无法分栏”；若在分栏模式下编辑区被缩窄，自动退回账号偏好对应的编辑模式（不改写偏好）。
  - 聚焦模式下同样可用，左右各占一半。
- 切换模式不丢失内容、不打断草稿自动保存；切回可编辑模式时恢复光标到切换前的位置（编辑器支持时）。

## 实现结构

- 新增 `useEditorViewMode`（`web/src/components/MemoEditor/edit/hooks/`）：
  - 状态 `viewMode: "rich" | "source" | "split" | "preview"`。
  - 初始值来自 `useSourceMode` 的账号偏好；切到 `rich`/`source` 时调用 `useSourceMode` 的 setter 持久化；`split`/`preview` 只存在组件状态里。
- `EditSession.tsx`：用 `viewMode` 取代当前的 `sourceMode` 对象，往下传给 `EditorContent` 和 `EditorToolbar`；`InsertMenu` 的 Markdown 勾选项改为读写 `viewMode`。
- `EditorContent.tsx` 按模式渲染：
  - `rich` / `source`：保持现有 `Editor`。
  - `preview`：渲染 `MemoContentView`（`view/MemoContentView.tsx`），传入当前草稿内容和附件（附件拼法沿用 `EditorContent.tsx` 现有逻辑），不传 `onTaskToggle`。
  - `split`：左侧 `Editor mode="source"`，右侧 `MemoContentView`；右侧内容用 150ms 防抖跟随草稿更新。
  - 预览与分栏时 `Editor` 不卸载（预览时隐藏），保证 `EditorController`、草稿与光标不受影响。
  - 草稿为空时，预览区显示“暂无内容可预览”。
- 新增 `EditorViewModeSwitch.tsx`（`edit/Toolbar/`），沿用现有 `Button`、`Tooltip` 组件，尺寸与“＋”菜单触发按钮一致（`size="md"`，工具栏行本身带 `mu-compact`）。
- 编辑区窄于分栏门槛时，四个按钮收成一个下拉按钮（图标显示当前模式），菜单中“分栏”项禁用并注明“屏幕太窄，无法分栏”，避免手机上工具栏溢出。
- 文案：在 `en.json` 新增 `editor.view-mode.{label,live,source,split,preview,split-too-narrow,preview-empty}`，并补齐全部 47 个语言文件（`tests/locale-resources.test.ts` 要求）；`zh-Hans`、`zh-Hant` 给出中文，其余语言暂用英文。

## 滚动同步

分栏模式下按滚动比例同步：一侧滚动时，另一侧滚到相同的百分比位置。用一个“正在同步”的标记防止两侧互相触发形成循环。比例同步在图片、Mermaid 图较多时会有偏差，作为已知限制接受。

## 错误处理

- 预览渲染异常（例如 Mermaid 语法错误）沿用 `MemoContentView` 现有的错误展示，不影响编辑。
- 持久化 `sourceMode` 失败时沿用 `useSourceMode` 现有的回滚和提示。

## 测试

- 单元测试 `useEditorViewMode`：初始值取自账号偏好；`split`/`preview` 不写入偏好；重新挂载后回到偏好模式。
- 组件测试：四种模式各自渲染正确的子组件；预览模式正文不可编辑；窄宽度下分栏按钮禁用。
- `pnpm lint`、类型检查、`locale-resources` 测试通过。
- 浏览器手动验证：四档切换、快捷键、分栏滚动同步、切换后内容与草稿保持一致。
