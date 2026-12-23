/** Typed renderer wrappers for `library:text:*` (search inside books). */

import type { TextHit, TextSearchRequest } from "@shared/search/types";
import { rpc } from "@/lib/ai/rpc";

export const textSearch = {
  /** Null when a newer search replaced this one. */
  search: (req: TextSearchRequest) => rpc("library:text:search", req),
  /** Every match in one book, in reading order. */
  book: (filePath: string, req: TextSearchRequest & { partial?: boolean }) => rpc("library:text:book", filePath, req),
  status: () => rpc("library:text:status"),
  open: (filePath: string, hit: Pick<TextHit, "chapterId" | "paraId">) =>
    rpc("library:text:open", filePath, { chapterId: hit.chapterId, paraId: hit.paraId }),
} as const;
