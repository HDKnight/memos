# 编辑器视图切换 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 笔记编辑器提供“实时预览 / 原文 / 分栏 / 预览”四档切换，保留现有实时预览编辑。

**Architecture:** 纯前端改动。新增 `useEditorViewMode` 管理四档状态（`rich`/`source` 写入账号偏好，`split`/`preview` 只在本次编辑有效）；`EditorContent` 按模式排布 `Editor`（始终挂载）与只读的 `MemoContentView`；工具栏新增分段切换控件；分栏时按比例同步两侧滚动。

**Tech Stack:** React 19、TypeScript、`@usememos/editor`、`@usememos/ui`、lucide-react、Vitest + Testing Library、Biome。

## Global Constraints

- 所有命令在 `F:\AI日常工具\memos\web` 下执行；首次需 `pnpm install`。
- 每个任务结束前 `pnpm lint` 与相关 `pnpm vitest run <file>` 必须通过；最后跑全量 `pnpm test`。
- 新增文案先加到 `src/locales/en.json`，再补齐全部 47 个语言文件；`zh-Hans`、`zh-Hant` 用中文，其余用英文。
- 文案 key 必须以字面量字符串出现在源码中（`tests/locale-resources.test.ts` 靠字面量统计引用）。
- 分栏最小编辑区宽度：560px；聚焦模式下分栏时聚焦框加宽到 `max-w-6xl`。
- 快捷键：`Ctrl/Cmd + Alt + P`。
- 分栏预览防抖：150ms。
- `split`/`preview` 不得写入 `userEditorSetting.sourceMode`。

---

## File Structure

| 文件 | 职责 |
| --- | --- |
| Create `src/components/MemoEditor/edit/hooks/useEditorViewMode.ts` | 四档状态机，派生出传给 `Editor` 的 `EditorMode` |
| Create `src/components/MemoEditor/edit/hooks/useElementWidthAtLeast.ts` | ResizeObserver 判断容器宽度是否达标 |
| Create `src/components/MemoEditor/edit/hooks/useScrollSync.ts` | 两个滚动容器按比例同步 |
| Create `src/components/MemoEditor/edit/Toolbar/EditorViewModeSwitch.tsx` | 四个图标按钮的分段控件 |
| Modify `src/components/MemoEditor/edit/types/components.ts` | 新增 `EditorViewMode`、`EditorViewModeControl`，给 props 加字段 |
| Modify `src/components/MemoEditor/edit/components/EditorContent.tsx` | 按模式排布编辑器与预览 |
| Modify `src/components/MemoEditor/edit/Toolbar/EditorToolbar.tsx` | 挂载切换控件，向 `InsertMenu` 传 `contentLocked` |
| Modify `src/components/MemoEditor/edit/Toolbar/InsertMenu.tsx` | 预览时禁用“插入图片”“绘图” |
| Modify `src/components/MemoEditor/edit/EditSession.tsx` | 组装上述各部分、快捷键、窄屏回退 |
| Modify `src/components/MemoEditor/edit/editor.css` | 预览区尺寸与滚动 |
| Modify `src/locales/*.json`（47 个） | `editor.view-mode.*` 文案 |
| Tests `tests/editor-view-mode.test.tsx`、`tests/editor-view-mode-switch.test.tsx`、`tests/editor-content-view-mode.test.tsx`、`tests/editor-scroll-sync.test.ts` | 新增 |
| Modify `tests/insert-menu.test.tsx` | 适配新 prop |

---

### Task 1: 视图模式状态 `useEditorViewMode`

**Files:**
- Modify: `src/components/MemoEditor/edit/types/components.ts`
- Create: `src/components/MemoEditor/edit/hooks/useEditorViewMode.ts`
- Test: `tests/editor-view-mode.test.tsx`

**Interfaces:**
- Produces:
  - `type EditorViewMode = "rich" | "source" | "split" | "preview"`（`types/components.ts`）
  - `interface EditorViewModeControl { mode: EditorViewMode; canSplit: boolean; onChange: (mode: EditorViewMode) => void }`（`types/components.ts`）
  - `useEditorViewMode(persisted: EditorMode, persist: (mode: EditorMode) => void): { mode: EditorViewMode; editorMode: EditorMode; setMode: (mode: EditorViewMode) => void; resetToPersisted: () => void; togglePreview: () => void }`

- [ ] **Step 1: 在 `types/components.ts` 末尾加类型**

```ts
/** How the composer shows the draft: the two editing modes, source beside a rendered preview, or the preview alone. */
export type EditorViewMode = "rich" | "source" | "split" | "preview";

export interface EditorViewModeControl {
  mode: EditorViewMode;
  /** The composer is wide enough to put source and preview side by side. */
  canSplit: boolean;
  onChange: (mode: EditorViewMode) => void;
}
```

- [ ] **Step 2: 写失败测试 `tests/editor-view-mode.test.tsx`**

```tsx
import { act, renderHook } from "@testing-library/react";
import type { EditorMode } from "@usememos/editor";
import { describe, expect, test, vi } from "vitest";
import { useEditorViewMode } from "@/components/MemoEditor/edit/hooks/useEditorViewMode";

const setup = (persisted: EditorMode = "rich") => {
  const persist = vi.fn();
  const hook = renderHook(({ value }) => useEditorViewMode(value, persist), { initialProps: { value: persisted } });
  return { persist, hook };
};

describe("useEditorViewMode", () => {
  test.each(["rich", "source"] as const)("starts in the saved editing mode (%s)", (persisted) => {
    const { hook } = setup(persisted);
    expect(hook.result.current.mode).toBe(persisted);
    expect(hook.result.current.editorMode).toBe(persisted);
  });

  test("saves rich and source as the account preference", () => {
    const { hook, persist } = setup("rich");
    act(() => hook.result.current.setMode("source"));
    expect(persist).toHaveBeenCalledWith("source");
  });

  test("keeps split and preview to this session and never saves them", () => {
    const { hook, persist } = setup("rich");
    act(() => hook.result.current.setMode("split"));
    expect(hook.result.current.mode).toBe("split");
    expect(hook.result.current.editorMode).toBe("source");
    act(() => hook.result.current.setMode("preview"));
    expect(hook.result.current.mode).toBe("preview");
    expect(persist).not.toHaveBeenCalled();
  });

  test("leaving split for the saved mode does not write the preference again", () => {
    const { hook, persist } = setup("rich");
    act(() => hook.result.current.setMode("split"));
    act(() => hook.result.current.setMode("rich"));
    expect(hook.result.current.mode).toBe("rich");
    expect(persist).not.toHaveBeenCalled();
  });

  test("a fresh session opens in the saved mode again", () => {
    const persist = vi.fn();
    const first = renderHook(() => useEditorViewMode("source", persist));
    act(() => first.result.current.setMode("preview"));
    first.unmount();
    const second = renderHook(() => useEditorViewMode("source", persist));
    expect(second.result.current.mode).toBe("source");
  });

  test("togglePreview returns to the mode it left, including split", () => {
    const { hook } = setup("rich");
    act(() => hook.result.current.setMode("split"));
    act(() => hook.result.current.togglePreview());
    expect(hook.result.current.mode).toBe("preview");
    expect(hook.result.current.editorMode).toBe("source");
    act(() => hook.result.current.togglePreview());
    expect(hook.result.current.mode).toBe("split");
  });

  test("resetToPersisted drops a session-only mode without saving", () => {
    const { hook, persist } = setup("rich");
    act(() => hook.result.current.setMode("split"));
    act(() => hook.result.current.resetToPersisted());
    expect(hook.result.current.mode).toBe("rich");
    expect(persist).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 3: 运行，确认失败**

Run: `pnpm vitest run tests/editor-view-mode.test.tsx`
Expected: FAIL，提示无法解析 `useEditorViewMode` 模块。

- [ ] **Step 4: 实现 `hooks/useEditorViewMode.ts`**

```ts
import type { EditorMode } from "@usememos/editor";
import { useCallback, useState } from "react";
import type { EditorViewMode } from "../types";

type SessionMode = Extract<EditorViewMode, "split" | "preview">;

const isSessionMode = (mode: EditorViewMode): mode is SessionMode => mode === "split" || mode === "preview";

const editorModeOf = (mode: EditorViewMode, fallback: EditorMode): EditorMode => {
  if (mode === "rich") return "rich";
  if (mode === "source" || mode === "split") return "source";
  return fallback;
};

/**
 * The composer's view mode. Rich and source are the account's saved preference;
 * split and preview belong to this editing session and are never saved.
 */
export const useEditorViewMode = (persisted: EditorMode, persist: (mode: EditorMode) => void) => {
  const [sessionMode, setSessionMode] = useState<SessionMode | null>(null);
  const [beforePreview, setBeforePreview] = useState<EditorViewMode | null>(null);
  const mode: EditorViewMode = sessionMode ?? persisted;

  const setMode = useCallback(
    (next: EditorViewMode) => {
      if (next === "preview" && mode !== "preview") setBeforePreview(mode);
      if (isSessionMode(next)) {
        setSessionMode(next);
        return;
      }
      setSessionMode(null);
      if (next !== persisted) persist(next);
    },
    [mode, persisted, persist],
  );

  const resetToPersisted = useCallback(() => setSessionMode(null), []);

  const togglePreview = useCallback(() => {
    setMode(mode === "preview" ? (beforePreview ?? persisted) : "preview");
  }, [beforePreview, mode, persisted, setMode]);

  const editorMode = editorModeOf(mode === "preview" ? (beforePreview ?? persisted) : mode, persisted);

  return { mode, editorMode, setMode, resetToPersisted, togglePreview };
};
```

- [ ] **Step 5: 运行测试，确认通过**

Run: `pnpm vitest run tests/editor-view-mode.test.tsx`
Expected: PASS（8 个用例）。

- [ ] **Step 6: Lint 并提交**

```bash
pnpm lint
git add src/components/MemoEditor/edit/types/components.ts src/components/MemoEditor/edit/hooks/useEditorViewMode.ts tests/editor-view-mode.test.tsx
git commit -m "feat(web): add editor view mode state"
```

---

### Task 2: 分段切换控件与文案

**Files:**
- Create: `src/components/MemoEditor/edit/Toolbar/EditorViewModeSwitch.tsx`
- Modify: `src/locales/*.json`（47 个）
- Test: `tests/editor-view-mode-switch.test.tsx`

**Interfaces:**
- Consumes: `EditorViewModeControl`（Task 1）
- Produces: `EditorViewModeSwitch: FC<{ control: EditorViewModeControl }>`（具名导出）；文案 key `editor.view-mode.label|live|source|split|preview|split-too-narrow|preview-empty`

- [ ] **Step 1: 写失败测试 `tests/editor-view-mode-switch.test.tsx`**

```tsx
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { EditorViewModeSwitch } from "@/components/MemoEditor/edit/Toolbar/EditorViewModeSwitch";
import type { EditorViewModeControl } from "@/components/MemoEditor/edit/types";

vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));

const renderSwitch = (control: Partial<EditorViewModeControl> = {}) => {
  const onChange = vi.fn();
  render(<EditorViewModeSwitch control={{ mode: "rich", canSplit: true, onChange, ...control }} />);
  return onChange;
};

describe("EditorViewModeSwitch", () => {
  test("offers the four modes in order and marks the current one", () => {
    renderSwitch({ mode: "source" });
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.getAttribute("aria-label"))).toEqual([
      "editor.view-mode.live",
      "editor.view-mode.source",
      "editor.view-mode.split",
      "editor.view-mode.preview",
    ]);
    expect(screen.getByRole("button", { name: "editor.view-mode.source" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "editor.view-mode.live" })).toHaveAttribute("aria-pressed", "false");
  });

  test("reports the chosen mode", () => {
    const onChange = renderSwitch();
    fireEvent.click(screen.getByRole("button", { name: "editor.view-mode.preview" }));
    expect(onChange).toHaveBeenCalledWith("preview");
  });

  test("blocks split when the composer is too narrow", () => {
    const onChange = renderSwitch({ canSplit: false });
    const split = screen.getByRole("button", { name: "editor.view-mode.split" });
    expect(split).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(split);
    expect(onChange).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run tests/editor-view-mode-switch.test.tsx`
Expected: FAIL，无法解析 `EditorViewModeSwitch`。

- [ ] **Step 3: 实现 `Toolbar/EditorViewModeSwitch.tsx`**

```tsx
import { Button, Tooltip } from "@usememos/ui";
import { CodeXmlIcon, Columns2Icon, EyeIcon, PencilLineIcon } from "lucide-react";
import type { FC } from "react";
import { useTranslate } from "@/utils/i18n";
import type { EditorViewModeControl } from "../types";

const VIEW_MODES = [
  { mode: "rich", icon: PencilLineIcon, labelKey: "editor.view-mode.live" },
  { mode: "source", icon: CodeXmlIcon, labelKey: "editor.view-mode.source" },
  { mode: "split", icon: Columns2Icon, labelKey: "editor.view-mode.split" },
  { mode: "preview", icon: EyeIcon, labelKey: "editor.view-mode.preview" },
] as const;

export const EditorViewModeSwitch: FC<{ control: EditorViewModeControl }> = ({ control }) => {
  const t = useTranslate();

  return (
    <div role="group" aria-label={t("editor.view-mode.label")} className="flex shrink-0 items-center gap-0.5">
      {VIEW_MODES.map(({ mode, icon: Icon, labelKey }) => {
        const label = t(labelKey);
        const active = control.mode === mode;
        const blocked = mode === "split" && !control.canSplit;
        return (
          <Tooltip.Root key={mode}>
            <Tooltip.Trigger
              render={
                <Button
                  variant={active ? "neutral" : "ghost"}
                  size="md"
                  icon={<Icon />}
                  aria-label={label}
                  aria-pressed={active}
                  disabled={blocked}
                  focusableWhenDisabled
                  onClick={() => control.onChange(mode)}
                />
              }
            />
            <Tooltip.Popup side="top">{blocked ? t("editor.view-mode.split-too-narrow") : label}</Tooltip.Popup>
          </Tooltip.Root>
        );
      })}
    </div>
  );
};
```

- [ ] **Step 4: 补齐 47 个语言文件**

在 `web/` 下临时建 `add-view-mode-locales.mjs`（不提交）：

```js
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const EN = {
  label: "View mode",
  live: "Live preview",
  source: "Source",
  split: "Split view",
  preview: "Preview",
  "split-too-narrow": "Too narrow for split view",
  "preview-empty": "Nothing to preview",
};
const ZH_HANS = {
  label: "视图模式",
  live: "实时预览",
  source: "原文",
  split: "分栏",
  preview: "预览",
  "split-too-narrow": "屏幕太窄，无法分栏",
  "preview-empty": "暂无内容可预览",
};
const ZH_HANT = {
  label: "檢視模式",
  live: "即時預覽",
  source: "原文",
  split: "分欄",
  preview: "預覽",
  "split-too-narrow": "螢幕太窄，無法分欄",
  "preview-empty": "暫無內容可預覽",
};
const BY_FILE = { "zh-Hans.json": ZH_HANS, "zh-Hant.json": ZH_HANT };

const dir = "src/locales";
for (const file of readdirSync(dir).filter((name) => name.endsWith(".json"))) {
  const path = `${dir}/${file}`;
  const raw = readFileSync(path, "utf8");
  const data = JSON.parse(raw);
  const editor = {};
  for (const [key, value] of Object.entries(data.editor)) {
    editor[key] = value;
    if (key === "markdown-mode") editor["view-mode"] = BY_FILE[file] ?? EN;
  }
  if (!editor["view-mode"]) editor["view-mode"] = BY_FILE[file] ?? EN;
  data.editor = editor;
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`);
}
```

Run:

```bash
node add-view-mode-locales.mjs
Remove-Item add-view-mode-locales.mjs
git diff --stat src/locales
```

Expected: 47 个文件，每个只有约 9 行新增、0 行删除。若出现删除行（格式差异），`git checkout src/locales` 后改为手工在 `"markdown-mode"` 行后插入同样的块。

- [ ] **Step 5: 运行测试**

Run: `pnpm vitest run tests/editor-view-mode-switch.test.tsx`
Expected: PASS（3 个用例）。`locale-resources` 中“references every English key”此时会因 `preview-empty` 尚未被引用而失败，属预期，Task 3 修复。

- [ ] **Step 6: Lint 并提交**

```bash
pnpm lint
git add src/components/MemoEditor/edit/Toolbar/EditorViewModeSwitch.tsx src/locales tests/editor-view-mode-switch.test.tsx
git commit -m "feat(web): add editor view mode switch"
```

---

### Task 3: 编辑区按模式排布 + 滚动同步

**Files:**
- Create: `src/components/MemoEditor/edit/hooks/useScrollSync.ts`
- Modify: `src/components/MemoEditor/edit/types/components.ts`（`EditorContentProps`）
- Modify: `src/components/MemoEditor/edit/components/EditorContent.tsx`
- Modify: `src/components/MemoEditor/edit/editor.css`
- Test: `tests/editor-scroll-sync.test.ts`、`tests/editor-content-view-mode.test.tsx`

**Interfaces:**
- Consumes: `EditorViewMode`（Task 1）
- Produces:
  - `syncScrollPosition(from: HTMLElement, to: HTMLElement): void`
  - `useScrollSync(getA: () => HTMLElement | null, getB: () => HTMLElement | null, enabled: boolean): void`
  - `EditorContentProps` 新增 `viewMode: EditorViewMode` 与 `editorMode: EditorMode`，删除 `sourceMode`

- [ ] **Step 1: 写失败测试 `tests/editor-scroll-sync.test.ts`**

```ts
import { describe, expect, test } from "vitest";
import { syncScrollPosition } from "@/components/MemoEditor/edit/hooks/useScrollSync";

const box = (scrollHeight: number, clientHeight: number, scrollTop = 0) => {
  const el = document.createElement("div");
  Object.defineProperty(el, "scrollHeight", { value: scrollHeight });
  Object.defineProperty(el, "clientHeight", { value: clientHeight });
  el.scrollTop = scrollTop;
  return el;
};

describe("syncScrollPosition", () => {
  test("moves the other pane to the same fraction of its scroll range", () => {
    const from = box(1100, 100, 500);
    const to = box(2100, 100);
    syncScrollPosition(from, to);
    expect(to.scrollTop).toBe(1000);
  });

  test("leaves the other pane alone when the source cannot scroll", () => {
    const from = box(100, 100, 0);
    const to = box(2100, 100, 40);
    syncScrollPosition(from, to);
    expect(to.scrollTop).toBe(40);
  });
});
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run tests/editor-scroll-sync.test.ts`
Expected: FAIL，模块不存在。

- [ ] **Step 3: 实现 `hooks/useScrollSync.ts`**

```ts
import { useEffect } from "react";

export const syncScrollPosition = (from: HTMLElement, to: HTMLElement) => {
  const range = from.scrollHeight - from.clientHeight;
  if (range <= 0) return;
  to.scrollTop = (from.scrollTop / range) * (to.scrollHeight - to.clientHeight);
};

/**
 * Keeps two scroll panes at the same fraction of their range. Proportional, not line by line:
 * tall rendered blocks such as images or diagrams make the panes drift apart.
 */
export const useScrollSync = (getA: () => HTMLElement | null, getB: () => HTMLElement | null, enabled: boolean) => {
  useEffect(() => {
    if (!enabled) return;
    const a = getA();
    const b = getB();
    if (!a || !b) return;
    // The pane being written to fires its own scroll event; skip it so the two do not echo.
    let echo: HTMLElement | null = null;
    const follow = (from: HTMLElement, to: HTMLElement) => () => {
      if (echo === from) {
        echo = null;
        return;
      }
      echo = to;
      syncScrollPosition(from, to);
    };
    const onA = follow(a, b);
    const onB = follow(b, a);
    a.addEventListener("scroll", onA, { passive: true });
    b.addEventListener("scroll", onB, { passive: true });
    return () => {
      a.removeEventListener("scroll", onA);
      b.removeEventListener("scroll", onB);
    };
  }, [enabled, getA, getB]);
};
```

- [ ] **Step 4: 运行，确认通过**

Run: `pnpm vitest run tests/editor-scroll-sync.test.ts`
Expected: PASS。

- [ ] **Step 5: 改 `EditorContentProps`**

在 `types/components.ts` 中，把 `EditorContentProps` 的 `sourceMode: EditorSourceModeToggle;` 替换为：

```ts
  viewMode: EditorViewMode;
  /** The editing mode the hidden or side-by-side Editor runs in. */
  editorMode: EditorMode;
```

并在文件顶部加 `import type { EditorMode } from "@usememos/editor";`。

- [ ] **Step 6: 写失败测试 `tests/editor-content-view-mode.test.tsx`**

```tsx
import { render, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { EditorContent } from "@/components/MemoEditor/edit/components/EditorContent";
import { createInitialState, EditorProvider } from "@/components/MemoEditor/edit/state";
import type { EditorViewMode } from "@/components/MemoEditor/edit/types";

vi.mock("@/utils/i18n", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/utils/i18n")>()),
  useTranslate: () => (key: string) => key,
}));
vi.mock("@/components/MemoEditor/edit/Editor", () => ({
  default: (props: { mode: string }) => <div data-testid="editor" data-mode={props.mode} />,
}));
vi.mock("@/components/MemoEditor/view/MemoContentView", () => ({
  MemoContentView: (props: { content: string }) => <div data-testid="preview">{props.content}</div>,
}));

const renderContent = (viewMode: EditorViewMode, content = "# Hello") => {
  const state = createInitialState();
  state.content = content;
  return render(
    <EditorProvider initialEditorState={state}>
      <EditorContent viewMode={viewMode} editorMode={viewMode === "rich" ? "rich" : "source"} onSubmit={vi.fn()} onFiles={vi.fn()} />
    </EditorProvider>,
  );
};

describe("EditorContent view modes", () => {
  test.each(["rich", "source"] as const)("%s shows only the editor", (mode) => {
    renderContent(mode);
    expect(screen.getByTestId("editor")).toHaveAttribute("data-mode", mode);
    expect(screen.getByTestId("editor")).toBeVisible();
    expect(screen.queryByTestId("preview")).toBeNull();
  });

  test("split shows the source editor beside the preview", () => {
    renderContent("split");
    expect(screen.getByTestId("editor")).toHaveAttribute("data-mode", "source");
    expect(screen.getByTestId("editor")).toBeVisible();
    expect(screen.getByTestId("preview")).toHaveTextContent("# Hello");
  });

  test("preview keeps the editor mounted but hidden", () => {
    renderContent("preview");
    expect(screen.getByTestId("editor").closest("[hidden]")).not.toBeNull();
    expect(screen.getByTestId("preview")).toHaveTextContent("# Hello");
  });

  test("an empty draft says there is nothing to preview", () => {
    renderContent("preview", "  ");
    expect(screen.getByText("editor.view-mode.preview-empty")).toBeInTheDocument();
    expect(screen.queryByTestId("preview")).toBeNull();
  });
});
```

- [ ] **Step 7: 运行，确认失败**

Run: `pnpm vitest run tests/editor-content-view-mode.test.tsx`
Expected: FAIL（`EditorContent` 还在读 `sourceMode`，split 用例找不到 preview）。

- [ ] **Step 8: 重写 `components/EditorContent.tsx`**

```tsx
import { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";
import { MemoContentView } from "../../view/MemoContentView";
import Editor from "../Editor";
import { useScrollSync } from "../hooks/useScrollSync";
import { useEditorContext, useEditorSelector } from "../state";
import type { EditorContentProps } from "../types";
import { attachmentOfLocalFile } from "../types/attachment";
import type { EditorController } from "../types/editorController";

const SPLIT_PREVIEW_DELAY_MS = 150;

// The editor itself is imported eagerly: the memo view needs it on every page, so
// splitting it would only make the composer paint empty for a beat. The session
// around it is what loads lazily (see MemoEditor.tsx).

/**
 * Hosts the Markdown Editor behind the EditorController contract, and the read-only
 * preview beside it or in its place. The Editor stays mounted in every mode so the
 * controller, caret and draft survive a switch.
 */
export const EditorContent = forwardRef<EditorController, EditorContentProps>(
  ({ placeholder, viewMode, editorMode, onSubmit, onFiles, onSuggestTags }, ref) => {
    const t = useTranslate();
    const { actions, dispatch } = useEditorContext();
    const content = useEditorSelector((s) => s.content);
    const isFocusMode = useEditorSelector((s) => s.ui.isFocusMode);
    const savedAttachments = useEditorSelector((s) => s.metadata.attachments);
    const localFiles = useEditorSelector((s) => s.localFiles);
    // An image placed in the text before it could upload is referred to by the ID it will
    // have, and resolves to its local bytes until then.
    const attachments = useMemo(
      () => [...savedAttachments, ...localFiles.flatMap((localFile) => attachmentOfLocalFile(localFile) ?? [])],
      [savedAttachments, localFiles],
    );

    const isSplit = viewMode === "split";
    const isPreview = viewMode === "preview";
    const [splitContent, setSplitContent] = useState(content);
    useEffect(() => {
      if (!isSplit) return;
      const timer = setTimeout(() => setSplitContent(content), SPLIT_PREVIEW_DELAY_MS);
      return () => clearTimeout(timer);
    }, [content, isSplit]);
    const previewContent = isSplit ? splitContent : content;

    const editorPaneRef = useRef<HTMLDivElement>(null);
    const previewPaneRef = useRef<HTMLDivElement>(null);
    const getEditorScroller = useCallback(() => editorPaneRef.current?.querySelector<HTMLElement>(".memo-editor-scroller") ?? null, []);
    const getPreviewScroller = useCallback(() => previewPaneRef.current, []);
    useScrollSync(getEditorScroller, getPreviewScroller, isSplit);

    const handleContentChange = (content: string) => {
      dispatch(actions.updateContent(content));
    };

    return (
      <div className={cn("relative flex w-full flex-1", isSplit ? "flex-row gap-4" : "flex-col", isFocusMode && "min-h-0")}>
        <div
          ref={editorPaneRef}
          hidden={isPreview}
          className={cn("flex min-w-0 flex-col", isSplit ? "flex-1 basis-0" : "w-full", isFocusMode && "min-h-0 flex-1")}
        >
          <Editor
            ref={ref}
            className="memo-editor-content"
            value={content}
            placeholder={placeholder || ""}
            isFocusMode={isFocusMode}
            mode={editorMode}
            attachments={attachments}
            onContentChange={handleContentChange}
            onSuggestTags={onSuggestTags}
            onFiles={onFiles}
            onSubmit={onSubmit}
          />
        </div>
        {(isSplit || isPreview) && (
          <div
            ref={previewPaneRef}
            data-focus-mode={isFocusMode || undefined}
            className={cn("memo-editor-preview min-w-0", isSplit ? "flex-1 basis-0 border-s border-mu-line ps-4" : "w-full")}
          >
            {previewContent.trim() ? (
              <MemoContentView content={previewContent} attachments={attachments} />
            ) : (
              <p className="text-sm text-mu-text-secondary">{t("editor.view-mode.preview-empty")}</p>
            )}
          </div>
        )}
      </div>
    );
  },
);

EditorContent.displayName = "EditorContent";
```

- [ ] **Step 9: 在 `editor.css` 的 `.memo-editor-content { ... }` 块之后加预览区样式**

```css
/* The rendered preview scrolls on its own, at the editor's height, so split panes line up. */
.memo-editor-preview {
  max-height: 50vh;
  overflow-y: auto;
  &[data-focus-mode] {
    flex: 1 1 0;
    min-height: 0;
    max-height: none;
  }
}
```

- [ ] **Step 10: 运行测试**

Run: `pnpm vitest run tests/editor-content-view-mode.test.tsx tests/editor-scroll-sync.test.ts`
Expected: PASS。`pnpm lint` 此时会因 `EditSession.tsx` 仍传 `sourceMode` 给 `EditorContent` 报类型错，属预期，Task 4 修复；本任务暂不跑 lint，直接提交。

- [ ] **Step 11: 提交**

```bash
git add src/components/MemoEditor/edit/hooks/useScrollSync.ts src/components/MemoEditor/edit/types/components.ts src/components/MemoEditor/edit/components/EditorContent.tsx src/components/MemoEditor/edit/editor.css tests/editor-scroll-sync.test.ts tests/editor-content-view-mode.test.tsx
git commit -m "feat(web): lay out editor and preview per view mode"
```

---

### Task 4: 接入会话、工具栏、快捷键与窄屏回退

**Files:**
- Create: `src/components/MemoEditor/edit/hooks/useElementWidthAtLeast.ts`
- Modify: `src/components/MemoEditor/edit/types/components.ts`（`EditorToolbarProps`、`InsertMenuProps`）
- Modify: `src/components/MemoEditor/edit/Toolbar/EditorToolbar.tsx`
- Modify: `src/components/MemoEditor/edit/Toolbar/InsertMenu.tsx`
- Modify: `src/components/MemoEditor/edit/EditSession.tsx`
- Modify: `tests/insert-menu.test.tsx`

**Interfaces:**
- Consumes: `useEditorViewMode`、`EditorViewModeControl`（Task 1）；`EditorViewModeSwitch`（Task 2）；`EditorContentProps.viewMode/editorMode`（Task 3）
- Produces: `useElementWidthAtLeast(ref: RefObject<HTMLElement | null>, minWidth: number): boolean`；`EditorToolbarProps.viewMode: EditorViewModeControl`；`InsertMenuProps.contentLocked?: boolean`

- [ ] **Step 1: 在 `tests/insert-menu.test.tsx` 追加失败用例，并给已有的 `EditorToolbar` 渲染补 `viewMode`**

在 `richMode` 常量后加：

```tsx
const viewMode = { mode: "rich" as const, canSplit: true, onChange: vi.fn() };
```

把文件末尾 `<EditorToolbar ... sourceMode={richMode}` 那一处加上 `viewMode={viewMode}`。给 `renderMenu` 增加第五个参数 `contentLocked = false`，并在 `<InsertMenu` 上传 `contentLocked={contentLocked}`。追加用例：

```tsx
  test("locks the actions that write into the text while previewing", () => {
    renderMenu(vi.fn(), false, false, richMode, true);
    fireEvent.click(screen.getByRole("button", { name: "common.add" }));

    expect(screen.getByRole("menuitem", { name: "editor.insert-menu.insert-image" })).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByRole("menuitem", { name: "editor.insert-menu.add-attachment" })).not.toHaveAttribute("aria-disabled", "true");
  });

  test("the toolbar carries the view mode switch", () => {
    render(
      <EditorProvider>
        <EditorToolbar onSave={vi.fn()} onAudioRecorderClick={vi.fn()} sourceMode={richMode} viewMode={viewMode} onInsertImages={vi.fn()} />
      </EditorProvider>,
    );
    expect(screen.getByRole("group", { name: "editor.view-mode.label" })).toBeInTheDocument();
  });
```

- [ ] **Step 2: 运行，确认失败**

Run: `pnpm vitest run tests/insert-menu.test.tsx`
Expected: FAIL（图片项没有被禁用；找不到 view-mode group）。

- [ ] **Step 3: 改 props 类型**

`types/components.ts`：`EditorToolbarProps` 在 `sourceMode: EditorSourceModeToggle;` 后加 `viewMode: EditorViewModeControl;`；`InsertMenuProps` 在 `sourceMode` 后加：

```ts
  /** Previewing: the actions that write into the text are unavailable. */
  contentLocked?: boolean;
```

- [ ] **Step 4: 改 `InsertMenu.tsx`**

把 `insertItems` 中 `inline-image` 与 `drawing` 两项加上 `disabled: props.contentLocked`，其余项加 `disabled: false`：

```tsx
  const insertItems = [
    { key: "attachment", label: t("editor.insert-menu.add-attachment"), icon: PaperclipIcon, onClick: handleAttachmentUploadClick, disabled: false },
    { key: "inline-image", label: t("editor.insert-menu.insert-image"), icon: ImageIcon, onClick: handleInlineImageUploadClick, disabled: Boolean(props.contentLocked) },
    ...(props.onDrawingClick
      ? [{ key: "drawing", label: t("editor.insert-menu.drawing"), icon: PaletteIcon, onClick: props.onDrawingClick, disabled: Boolean(props.contentLocked) }]
      : []),
    { key: "audio", label: t("editor.audio-recorder.trigger"), icon: MicIcon, onClick: props.onAudioRecorderClick, disabled: false },
    { key: "link", label: t("editor.insert-menu.link-memo"), icon: LinkIcon, onClick: handleOpenLinkDialog, disabled: false },
    { key: "location", label: t("editor.insert-menu.add-location"), icon: MapPinIcon, onClick: handleLocationClick, disabled: false },
  ];
```

渲染处改为 `disabled={props.isSaving || item.disabled}`。

- [ ] **Step 5: 改 `EditorToolbar.tsx`**

解构参数加 `viewMode`；导入 `import { EditorViewModeSwitch } from "./EditorViewModeSwitch";`；`<InsertMenu` 加 `contentLocked={viewMode.mode === "preview"}`；在 `<AudienceMenu ... />` 之后加：

```tsx
        <EditorViewModeSwitch control={viewMode} />
```

- [ ] **Step 6: 运行，确认通过**

Run: `pnpm vitest run tests/insert-menu.test.tsx`
Expected: PASS。

- [ ] **Step 7: 实现 `hooks/useElementWidthAtLeast.ts`**

```ts
import { type RefObject, useEffect, useState } from "react";

/** Whether the element is at least `minWidth` wide, tracked as it resizes. False until measured. */
export const useElementWidthAtLeast = (ref: RefObject<HTMLElement | null>, minWidth: number) => {
  const [wide, setWide] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= minWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref, minWidth]);

  return wide;
};
```

- [ ] **Step 8: 改 `EditSession.tsx`**

导入：

```tsx
import { useEditorViewMode } from "./hooks/useEditorViewMode";
import { useElementWidthAtLeast } from "./hooks/useElementWidthAtLeast";
import type { EditorViewModeControl } from "./types";
```

把现有三行

```tsx
  const [editorMode, setEditorMode] = useSourceMode();
  const isSourceMode = editorMode === "source";
  const sourceMode = { isSourceMode, onToggle: () => setEditorMode(isSourceMode ? "rich" : "source") };
```

替换为：

```tsx
  const [editorMode, setEditorMode] = useSourceMode();
  const view = useEditorViewMode(editorMode, setEditorMode);
  // In split the text is edited as source, so the ＋ menu's Markdown item reads as on.
  const isSourceMode = view.mode === "source" || view.mode === "split";
  const sourceMode = { isSourceMode, onToggle: () => view.setMode(isSourceMode ? "rich" : "source") };
```

在 `const { containerRef: editorContainerRef, ... } = useFocusMode(isFocusMode);` 之后加：

```tsx
  const canSplit = useElementWidthAtLeast(editorContainerRef, 560);
  const viewModeControl: EditorViewModeControl = { mode: view.mode, canSplit, onChange: view.setMode };

  useEffect(() => {
    if (!canSplit && view.mode === "split") view.resetToPersisted();
  }, [canSplit, view.mode, view.resetToPersisted]);

  useEffect(() => {
    const container = editorContainerRef.current;
    if (!container) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.altKey && (event.ctrlKey || event.metaKey) && event.code === "KeyP") {
        event.preventDefault();
        view.togglePreview();
      }
    };
    container.addEventListener("keydown", onKeyDown, true);
    return () => container.removeEventListener("keydown", onKeyDown, true);
  }, [editorContainerRef, view.togglePreview]);
```

`useMemoInit({ editorRef, draftKey, autoFocus, mode: editorMode })` 保持不变（它用账号偏好决定首次打开的模式）。

`<EditorContent` 的 `sourceMode={sourceMode}` 改为：

```tsx
          viewMode={view.mode}
          editorMode={view.editorMode}
```

`<EditorToolbar` 在 `sourceMode={sourceMode}` 后加 `viewMode={viewModeControl}`。

- [ ] **Step 9: 全量检查**

Run:

```bash
pnpm lint
pnpm test
```

Expected: lint 无错误；全部测试通过（含 `locale-resources`、`insert-menu`、`edit-session-tag-suggestions`、`editor-commit-button`）。若其他已有测试渲染 `EditorToolbar` / `EditorContent` 时缺 `viewMode`，按 Step 1 的写法补上 `viewMode` 常量。

- [ ] **Step 10: 浏览器手动验证**

```bash
pnpm dev
```

后端按仓库 README 启动（或把 `vite` 代理指向已有的 memos 服务）。逐项确认：
1. 工具栏出现四个图标；默认高亮与账号偏好一致。
2. 实时预览、原文切换后刷新页面仍保持（写入了偏好）。
3. 分栏：左原文可编辑，右侧约 150ms 后更新；滚动一侧另一侧跟随。
4. 预览：正文不可编辑，“＋”菜单中插入图片、绘图为灰色；可见性仍可改；保存成功。
5. `Ctrl+Alt+P` 在当前模式与预览间来回切换。
6. 把窗口缩到很窄：分栏按钮变灰并提示；处于分栏时自动回到偏好模式。
7. 进入聚焦模式后四档均可用，分栏左右各半并占满高度。
8. 关闭再打开编辑器：回到偏好模式，而不是上次的分栏或预览。

- [ ] **Step 11: 提交**

```bash
git add src/components/MemoEditor tests
git commit -m "feat(web): switch the composer between live, source, split and preview"
```
