import { Button, Menu, Tooltip } from "@usememos/ui";
import { CodeXmlIcon, Columns2Icon, EyeIcon, PencilLineIcon } from "lucide-react";
import type { FC } from "react";
import { useTranslate } from "@/utils/i18n";
import { altModifierGlyph, primaryModifierGlyph } from "@/utils/platform";
import type { EditorViewMode, EditorViewModeControl } from "../types";

const VIEW_MODES = [
  { mode: "rich", icon: PencilLineIcon, labelKey: "editor.view-mode.live" },
  { mode: "source", icon: CodeXmlIcon, labelKey: "editor.view-mode.source" },
  { mode: "split", icon: Columns2Icon, labelKey: "editor.view-mode.split" },
  { mode: "preview", icon: EyeIcon, labelKey: "editor.view-mode.preview" },
] as const;

const PREVIEW_KEYSHORTCUTS = "Control+Alt+P Meta+Alt+P";

/**
 * The composer's four view modes. A composer too narrow for split (every phone) gets one
 * menu button instead, so the row of four does not crowd the toolbar's commit actions.
 */
export const EditorViewModeSwitch: FC<{ control: EditorViewModeControl }> = ({ control }) => {
  const t = useTranslate();
  const groupLabel = t("editor.view-mode.label");

  if (!control.canSplit) {
    const current = VIEW_MODES.find(({ mode }) => mode === control.mode) ?? VIEW_MODES[0];
    const triggerLabel = `${groupLabel}: ${t(current.labelKey)}`;
    return (
      <Menu.Root modal={false}>
        <Tooltip.Root>
          <Tooltip.Trigger
            render={<Menu.Trigger render={<Button variant="neutral" size="md" aria-label={triggerLabel} icon={<current.icon />} />} />}
          />
          <Tooltip.Popup>{triggerLabel}</Tooltip.Popup>
        </Tooltip.Root>
        <Menu.Popup align="start">
          <Menu.RadioGroup value={control.mode} onValueChange={(next: EditorViewMode) => control.onChange(next)}>
            {VIEW_MODES.map(({ mode, icon: Icon, labelKey }) => (
              <Menu.RadioItem
                key={mode}
                value={mode}
                icon={<Icon />}
                closeOnClick
                disabled={mode === "split"}
                description={mode === "split" ? t("editor.view-mode.split-too-narrow") : undefined}
              >
                {t(labelKey)}
              </Menu.RadioItem>
            ))}
          </Menu.RadioGroup>
        </Menu.Popup>
      </Menu.Root>
    );
  }

  return (
    <div role="group" aria-label={groupLabel} className="flex shrink-0 items-center gap-0.5">
      {VIEW_MODES.map(({ mode, icon: Icon, labelKey }) => {
        const label = t(labelKey);
        const active = control.mode === mode;
        const isPreview = mode === "preview";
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
                  aria-keyshortcuts={isPreview ? PREVIEW_KEYSHORTCUTS : undefined}
                  onClick={() => control.onChange(mode)}
                />
              }
            />
            <Tooltip.Popup side="top" shortcut={isPreview ? `${primaryModifierGlyph()} ${altModifierGlyph()} P` : undefined}>
              {label}
            </Tooltip.Popup>
          </Tooltip.Root>
        );
      })}
    </div>
  );
};
