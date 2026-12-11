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
import type { DragEvent } from "react";
import { useOverflowTitle } from "@/hooks";
import { type DropZone, dropZoneAt } from "@/lib/folder-drop";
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

/**
 * Drag and drop on the rows, an enhancement over the row menu's "Move…": a folder is dragged to
 * move or reorder it, a memo (by its permalink) to file it. The section owns the drag's state.
 */
export interface FolderRowDnd {
  /** The row and zone a drop would land in right now. */
  hover?: { folder: string; zone: DropZone };
  /** The folder being dragged, which reads dimmed. */
  dragging?: string;
  onDragStart: (folder: Folder, event: DragEvent<HTMLDivElement>) => void;
  onDragEnd: () => void;
  /** The zone a drop at `zone` would land in, or undefined when the row does not take what is dragged. */
  accept: (folder: Folder, zone: DropZone, event: DragEvent<HTMLDivElement>) => DropZone | undefined;
  onHover: (target?: { folder: string; zone: DropZone }) => void;
  onDrop: (folder: Folder, zone: DropZone, event: DragEvent<HTMLDivElement>) => void;
}

interface Props extends FolderRowActions {
  node: FolderNode;
  activeName?: string;
  /** Folders on the way to the active one; they read a step stronger so the selection's place stays visible. */
  activeAncestors: ReadonlySet<string>;
  expanded: ReadonlySet<string>;
  dnd: FolderRowDnd;
}

const zoneOf = (event: DragEvent<HTMLDivElement>): DropZone => {
  const rect = event.currentTarget.getBoundingClientRect();
  return dropZoneAt(event.clientY - rect.top, rect.height);
};

const FolderTreeRow = ({ node, activeName, activeAncestors, expanded, dnd, ...actions }: Props) => {
  const t = useTranslate();
  const { folder, children, depth } = node;
  const hasChildren = children.length > 0;
  const open = hasChildren && expanded.has(folder.name);
  const active = activeName === folder.name;
  const state = active ? "checked" : "idle";
  const { ref: labelRef, title } = useOverflowTitle<HTMLSpanElement>(folder.title);
  const RestIcon = open ? FolderOpenIcon : FolderIcon;
  const dropZone = dnd.hover?.folder === folder.name ? dnd.hover.zone : undefined;
  const indent = 8 + depth * INDENT_STEP;

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    const zone = dnd.accept(folder, zoneOf(event), event);
    if (!zone) {
      if (dropZone) dnd.onHover(undefined);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (zone !== dropZone) dnd.onHover({ folder: folder.name, zone });
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    const zone = dnd.accept(folder, zoneOf(event), event);
    if (!zone) return;
    event.preventDefault();
    dnd.onDrop(folder, zone, event);
  };

  return (
    <div className="w-full min-w-0">
      <div
        role="treeitem"
        aria-level={depth + 1}
        aria-selected={active || undefined}
        aria-expanded={hasChildren ? open : undefined}
        {...sidebarRowStateAttributes(state)}
        draggable
        onDragStart={(event) => dnd.onDragStart(folder, event)}
        onDragEnd={dnd.onDragEnd}
        onDragOver={handleDragOver}
        onDragLeave={(event) => {
          if (dropZone && !event.currentTarget.contains(event.relatedTarget as Node | null)) dnd.onHover(undefined);
        }}
        onDrop={handleDrop}
        data-drop-zone={dropZone}
        className={cn(
          SIDEBAR_ROW_BOX_CLASSES,
          "group/folder relative pe-1",
          sidebarRowStateClasses(state),
          !active && activeAncestors.has(folder.name) && "text-mu-text/75",
          dropZone === "inside" && "bg-mu-primary/12 text-mu-text hover:bg-mu-primary/12",
          dnd.dragging === folder.name && "opacity-50",
        )}
        style={{ paddingInlineStart: indent }}
      >
        {(dropZone === "before" || dropZone === "after") && (
          // The insertion line starts at the row's label rail, so its depth shows where the folder lands.
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute end-1 h-0.5 rounded-full bg-mu-primary",
              dropZone === "before" ? "-top-px" : "-bottom-px",
            )}
            style={{ insetInlineStart: indent }}
          />
        )}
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
              dnd={dnd}
              {...actions}
            />
          ))}
        </div>
      )}
    </div>
  );
};

export default FolderTreeRow;
