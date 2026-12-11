import { Menu } from "@usememos/ui";
import {
  ChevronRightIcon,
  FolderIcon,
  FolderInputIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  MoreHorizontalIcon,
  PencilIcon,
  Trash2Icon,
} from "lucide-react";
import { useOverflowTitle } from "@/hooks";
import type { FolderNode } from "@/lib/folder-tree";
import { cn } from "@/lib/utils";
import type { Folder } from "@/types/proto/api/folder_service_pb";
import { useTranslate } from "@/utils/i18n";
import {
  SIDEBAR_ROW_BOX_CLASSES,
  SIDEBAR_ROW_ICON_CLASSES,
  SIDEBAR_ROW_LABEL_CLASSES,
  SIDEBAR_ROW_SLOT_BUTTON_CLASSES,
  SIDEBAR_ROW_SLOT_CLASSES,
  sidebarRowStateAttributes,
  sidebarRowStateClasses,
} from "./SidebarRow";

/** Same step as the tag tree, the sidebar's other nested list. */
const INDENT_STEP = 12;

const ROW_MENU_TRIGGER_CLASSES = cn(
  SIDEBAR_ROW_SLOT_BUTTON_CLASSES,
  "text-mu-text-secondary transition-opacity md:opacity-0 md:group-hover/folder:opacity-100 md:focus-visible:opacity-100 data-popup-open:opacity-100",
);

export interface FolderRowActions {
  onSelect: (folder: Folder) => void;
  onToggle: (name: string) => void;
  onCreateChild: (folder: Folder) => void;
  onRename: (folder: Folder) => void;
  onMove: (folder: Folder) => void;
  onDelete: (folder: Folder) => void;
}

interface Props extends FolderRowActions {
  node: FolderNode;
  activeName?: string;
  /** Folders on the way to the active one; they read a step stronger so the selection's place stays visible. */
  activeAncestors: ReadonlySet<string>;
  expanded: ReadonlySet<string>;
}

const FolderTreeRow = ({ node, activeName, activeAncestors, expanded, ...actions }: Props) => {
  const t = useTranslate();
  const { folder, children, depth } = node;
  const hasChildren = children.length > 0;
  const open = hasChildren && expanded.has(folder.name);
  const active = activeName === folder.name;
  const state = active ? "checked" : "idle";
  const { ref: labelRef, title } = useOverflowTitle<HTMLSpanElement>(folder.title);
  const RestIcon = open ? FolderOpenIcon : FolderIcon;

  return (
    <div className="w-full min-w-0">
      <div
        role="treeitem"
        aria-level={depth + 1}
        aria-selected={active || undefined}
        aria-expanded={hasChildren ? open : undefined}
        {...sidebarRowStateAttributes(state)}
        className={cn(
          SIDEBAR_ROW_BOX_CLASSES,
          "group/folder pe-1",
          sidebarRowStateClasses(state),
          !active && activeAncestors.has(folder.name) && "text-mu-text/75",
        )}
        style={{ paddingInlineStart: 8 + depth * INDENT_STEP }}
      >
        {hasChildren && (
          // The folder icon holds the slot at rest; pointing at the row swaps in the disclosure.
          <button
            type="button"
            aria-label={`${open ? t("common.collapse") : t("common.expand")} ${folder.title}`}
            aria-expanded={open}
            className={SIDEBAR_ROW_SLOT_BUTTON_CLASSES}
            onClick={() => actions.onToggle(folder.name)}
          >
            <RestIcon aria-hidden="true" className={cn(SIDEBAR_ROW_ICON_CLASSES, "group-hover:hidden group-has-[:focus-visible]:hidden")} />
            <ChevronRightIcon
              aria-hidden="true"
              className={cn(
                "mu-icon-sm me-auto hidden shrink-0 text-mu-text-secondary/70 transition-transform group-hover:block group-has-[:focus-visible]:block",
                open ? "rotate-90" : "rtl:rotate-180",
              )}
            />
          </button>
        )}
        <button
          type="button"
          aria-pressed={active || undefined}
          title={title}
          className={SIDEBAR_ROW_LABEL_CLASSES}
          onClick={() => actions.onSelect(folder)}
        >
          {!hasChildren && (
            <span className={SIDEBAR_ROW_SLOT_CLASSES} aria-hidden="true">
              <FolderIcon className={SIDEBAR_ROW_ICON_CLASSES} />
            </span>
          )}
          <span ref={labelRef} className="min-w-0 flex-1 truncate">
            {folder.title}
          </span>
        </button>
        <Menu.Root modal={false}>
          <Menu.Trigger
            nativeButton={false}
            render={
              <span role="button" tabIndex={0} aria-label={`${t("common.more")} ${folder.title}`} className={ROW_MENU_TRIGGER_CLASSES} />
            }
          >
            <MoreHorizontalIcon className="mu-icon-sm" />
          </Menu.Trigger>
          <Menu.Popup align="end">
            <Menu.Item icon={<FolderPlusIcon />} onClick={() => actions.onCreateChild(folder)}>
              {t("folder.create-child")}
            </Menu.Item>
            <Menu.Item icon={<PencilIcon />} onClick={() => actions.onRename(folder)}>
              {t("folder.rename")}
            </Menu.Item>
            <Menu.Item icon={<FolderInputIcon />} onClick={() => actions.onMove(folder)}>
              {t("folder.move")}
            </Menu.Item>
            <Menu.Separator />
            <Menu.Item icon={<Trash2Icon />} onClick={() => actions.onDelete(folder)} danger>
              {t("folder.delete")}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Root>
      </div>

      {open && (
        <div className="mt-0.5 flex w-full min-w-0 flex-col gap-0.5" role="group">
          {children.map((child) => (
            <FolderTreeRow
              key={child.folder.name}
              node={child}
              activeName={activeName}
              activeAncestors={activeAncestors}
              expanded={expanded}
              {...actions}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default FolderTreeRow;
