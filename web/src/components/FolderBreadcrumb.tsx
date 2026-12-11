import { FolderIcon } from "lucide-react";
import { Fragment } from "react";
import { type FilterFactor, useMemoFilterContext } from "@/contexts/MemoFilterContext";
import { useSpaceContext } from "@/contexts/SpaceContext";
import { useFolders } from "@/hooks/useFolderQueries";
import { folderPath } from "@/lib/folder-tree";
import { cn } from "@/lib/utils";
import type { Folder } from "@/types/proto/api/folder_service_pb";
import { useTranslate } from "@/utils/i18n";

const NO_FOLDERS: Folder[] = [];

/** A list that renders this breadcrumb leaves these factors out of its filter chips. */
export const FOLDER_BREADCRUMB_FACTORS: readonly FilterFactor[] = ["folder"];

const SEGMENT_CLASSES =
  "min-w-0 max-w-48 truncate rounded-mu-sm px-1 transition-colors border border-transparent mu-focus focus-visible:border-mu-focus";

/** The open folder's path above the list; each level narrows back to that folder, the first clears the folder. */
const FolderBreadcrumb = ({ className }: { className?: string }) => {
  const t = useTranslate();
  const { selectedSpaceName } = useSpaceContext();
  const { getFiltersByFactor, addFilter, removeFiltersByFactor } = useMemoFilterContext();
  const activeName = getFiltersByFactor("folder")[0]?.value;
  const { data: folders = NO_FOLDERS } = useFolders(selectedSpaceName, { enabled: Boolean(activeName) });

  if (!activeName) {
    return null;
  }

  const path = folderPath(folders, activeName);
  // Until the list arrives (or for a folder outside this scope), the URL's folder id stands in for its path.
  const segments =
    path.length > 0
      ? path.map((folder) => ({ name: folder.name, title: folder.title }))
      : [{ name: activeName, title: activeName.split("/").pop() ?? activeName }];

  const openFolder = (name: string) => {
    removeFiltersByFactor("folder");
    addFilter({ factor: "folder", value: name });
  };

  return (
    <nav aria-label={t("folder.folders")} className={cn("flex w-full min-w-0 items-center", className)}>
      <ol className="flex min-w-0 flex-wrap items-center gap-x-0.5 gap-y-1 mu-label-sm text-mu-text-secondary">
        <li className="flex min-w-0 items-center">
          <FolderIcon aria-hidden="true" className="mu-icon-sm me-1 shrink-0 text-mu-text-secondary/70" />
          <button
            type="button"
            className={cn(SEGMENT_CLASSES, "hover:bg-mu-hover hover:text-mu-text")}
            onClick={() => removeFiltersByFactor("folder")}
          >
            {t("folder.all-memos")}
          </button>
        </li>
        {segments.map((segment, index) => {
          const current = index === segments.length - 1;
          return (
            <Fragment key={segment.name}>
              <li aria-hidden="true" className="text-mu-text-secondary/40">
                /
              </li>
              <li className="flex min-w-0 items-center">
                {current ? (
                  <span aria-current="page" title={segment.title} className={cn(SEGMENT_CLASSES, "text-mu-text")}>
                    {segment.title}
                  </span>
                ) : (
                  <button
                    type="button"
                    title={segment.title}
                    className={cn(SEGMENT_CLASSES, "hover:bg-mu-hover hover:text-mu-text")}
                    onClick={() => openFolder(segment.name)}
                  >
                    {segment.title}
                  </button>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
};

export default FolderBreadcrumb;
