/**
 * Typed renderer wrappers for `book:*` and `lexicon:*` (owner WS-C).
 * `lexicon` events (src/lib/ai/events.ts) announce a new lexicon version.
 */

import type { AnchorKind, AnnotationPatch, BookAnchor, ChapterId, LexiconEntry, NewBookAnnotation, ParaId, ParaRef } from "@shared/pipeline/types";
import type { NotesExportRequest } from "@shared/notes/types";
import type { FindRequest } from "@shared/find/types";
import type { ComicView } from "@shared/comic/types";
import { rpc } from "@/lib/ai/rpc";

export const book = {
  /** Parsed, sanitized, id-assigned content; format resolved in main (no guessing). */
  content: (filePath: string) => rpc("book:content", filePath),
  /** Chapters without their text: use this, not `content`, for anything that only lists chapters. */
  outline: (filePath: string) => rpc("book:outline", filePath),
  chapter: (filePath: string, index: number) => rpc("book:chapter", filePath, index),
  find: (filePath: string, req: FindRequest) => rpc("book:find", filePath, req),
  /** Comics: page manifest + the series' saved view. */
  comic: (filePath: string) => rpc("book:comic", filePath),
  comicSizes: (filePath: string) => rpc("book:comic:sizes", filePath),
  saveComicView: (filePath: string, view: ComicView) => rpc("book:comic:view", filePath, view),
  reveal: (filePath: string, ref: ParaRef) => rpc("book:reveal", filePath, ref),
  readMarks: (filePath: string) => rpc("book:readMarks:get", filePath),
  setReadMark: (filePath: string, chapterId: ChapterId, paraId: ParaId) =>
    rpc("book:readMarks:set", filePath, chapterId, paraId),
  /** User comments/highlights (ParaRef-anchored). The first call per book runs the legacy migration. */
  annotations: (filePath: string) => rpc("book:annotations:list", filePath),
  addAnnotation: (a: NewBookAnnotation) => rpc("book:annotations:add", a),
  deleteAnnotation: (id: number) => rpc("book:annotations:delete", id),
  updateAnnotations: (ids: number[], patch: AnnotationPatch) => rpc("book:annotations:update", ids, patch),
  /** Highlights, notes, quotes and bookmarks in reading order: one book, or all of them. */
  notes: (filePath?: string) => (filePath ? rpc("book:notes:list", filePath) : rpc("book:notes:list")),
  exportNotes: (req: NotesExportRequest) => rpc("book:notes:export", req),
  saveCard: (png: Uint8Array, name: string) => rpc("book:card:save", png, name),
  copyCard: (png: Uint8Array) => rpc("book:card:copy", png),
  /** ParaRefs of quotes/bookmarks (rows kept in legacy tables). */
  anchors: (filePath: string) => rpc("book:anchors:list", filePath),
  setAnchor: (a: BookAnchor) => rpc("book:anchors:set", a),
  deleteAnchor: (kind: AnchorKind, refId: string) => rpc("book:anchors:delete", kind, refId),
} as const;

export const lexicon = {
  get: () => rpc("lexicon:get"),
  set: (entries: LexiconEntry[]) => rpc("lexicon:set", entries),
} as const;
