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
