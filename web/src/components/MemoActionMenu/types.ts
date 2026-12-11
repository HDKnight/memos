import type { RefObject } from "react";
import type { Memo } from "@/types/proto/api/memo_service_pb";

export interface MemoActionMenuProps {
  cardRef?: RefObject<HTMLElement | null>;
  memo: Memo;
  parentPage?: string;
  readonly?: boolean;
  onEdit?: () => void;
  /** Offers "Move to folder" on a top-level memo; only its author can file it. */
  onMoveToFolder?: () => void;
}
