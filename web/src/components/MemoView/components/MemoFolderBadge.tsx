import { badgeClasses } from "@usememos/ui";
import { FolderIcon } from "lucide-react";
import { useLocation } from "react-router-dom";
import { useOptionalMemoFilterContext } from "@/contexts/MemoFilterContext";
import { useSpaceContext } from "@/contexts/SpaceContext";
import { useFolders } from "@/hooks/useFolderQueries";
import useNavigateTo from "@/hooks/useNavigateTo";
import { folderPathLabel } from "@/lib/folder-tree";
import { cn } from "@/lib/utils";
import { getFolderViewPath, ROUTES, resolveCollectionRoute } from "@/router/routes";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { useTranslate } from "@/utils/i18n";

interface MemoFolderBadgeProps {
  memo: Pick<Memo, "folder" | "space" | "parent">;
}

/**
 * The memo's folder as its path, opening the folder's list. A folder belongs to one place, so
 * a memo shown outside it (a Space's memo on the personal Home, or any memo on its own page)
 * opens the list of its place instead of narrowing this one. A folder the viewer's list does not
 * hold, such as a Space an admin is not a member of, shows nothing rather than an id.
 */
const MemoFolderBadge = ({ memo }: MemoFolderBadgeProps) => {
  const t = useTranslate();
  const location = useLocation();
  const navigateTo = useNavigateTo();
  const filterContext = useOptionalMemoFilterContext();
  const { selectedSpaceName } = useSpaceContext();
  const folder = memo.parent ? undefined : memo.folder || undefined;
  const { data: folders } = useFolders(memo.space || undefined, { enabled: Boolean(folder) });
  const label = folder && folders ? folderPathLabel(folders, folder) : undefined;

  if (!folder || !label) return null;

  const listsMemosHere = resolveCollectionRoute(location.pathname).isCollection || location.pathname === ROUTES.ARCHIVED;
  const samePlace = (memo.space || undefined) === (selectedSpaceName || undefined);

  const openFolder = () => {
    if (filterContext && listsMemosHere && samePlace) {
      filterContext.removeFiltersByFactor("folder");
      filterContext.addFilter({ factor: "folder", value: folder });
      return;
    }
    navigateTo(getFolderViewPath(folder, memo.space || undefined));
  };

  return (
    <button
      type="button"
      title={label}
      onClick={openFolder}
      className={cn(
        badgeClasses({ tone: "outline" }),
        "min-w-0 max-w-40 shrink cursor-pointer transition-colors hover:text-mu-text sm:max-w-56 mu-focus focus-visible:border-mu-focus",
      )}
    >
      <FolderIcon aria-hidden="true" className="mu-icon-xs shrink-0" />
      <span className="min-w-0 truncate">
        <span className="mu-visually-hidden">{t("folder.folder")}:</span> {label}
      </span>
    </button>
  );
};

export default MemoFolderBadge;
