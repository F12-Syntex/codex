/**
 * The reader's notes as one list, and their way out of the app. Backs `book:notes:*` and
 * `book:card:*`.
 *
 * `collectNotes` joins `annotations` (highlights, comments), `quotes` and `bookmarks` (legacy
 * tables + `para_anchors`) into `NoteItem`s in reading order. For one book the positions come
 * from its parse; for the whole library they come from the rows, so no book is parsed except to
 * place old comments that never stored a position (done once, then remembered).
 *
 * File paths only ever come from the native save dialog, which `main.ts` injects
 * (`configureNotesIO`): do not import `electron` here.
 */

import path from "node:path";
import { promises as fs } from "node:fs";
import type { SqlDb } from "../db/sql";
import type { BookContentV2, ParaRef } from "../shared/pipeline/types";
import { locateQuote } from "../shared/pipeline/annotate";
import { compareNotes, EXPORT_FORMATS, formatNotes, safeFileName } from "../shared/notes/format";
import { DEFAULT_HIGHLIGHT_COLOR, isHighlightColor, type NoteItem, type NotesExportRequest, type SaveResult } from "../shared/notes/types";
import type { AnnotationPosition } from "./anchors";

const EXCERPT = 240;

export interface SaveDialogOptions {
  title: string;
  defaultPath: string;
  filters: { name: string; extensions: string[] }[];
}

/** Electron pieces, provided by main.ts (tests inject fakes). */
export interface NotesIO {
  /** Resolves to the chosen path, or null when cancelled. `senderId` owns the dialog. */
  pickSavePath(senderId: number, opts: SaveDialogOptions): Promise<string | null>;
  copyImage(png: Buffer): void;
}
let io: NotesIO | null = null;
export function configureNotesIO(next: NotesIO | null): void {
  io = next;
}
const needIO = (): NotesIO => {
  if (!io) throw new Error("book: saving is unavailable here");
  return io;
};

export interface NotesDeps {
  db: SqlDb;
  getBook(filePath: string): Promise<BookContentV2>;
}

// ── Collect ─────────────────────────────────────────────────────────────────

interface AnnotationRow {
  id: number; file_path: string; chapter_id: string; para_id: string; kind: string; text: string | null; quote: string | null;
  created_at: number; color: string | null; start_offset: number | null; group_id: string | null;
  chapter_index: number | null; para_index: number | null; chapter_title: string | null;
}
interface QuoteRow {
  id: number; filePath: string; chapterIndex: number; paragraphIndex: number; text: string;
  chapterTitle: string | null; bookTitle: string | null; speaker: string | null; note: string | null; createdAt: string | null;
}
interface BookmarkRow { id: number; filePath: string; chapterIndex: number; paragraphIndex: number; label: string | null; createdAt: string | null }
interface AnchorRow { kind: string; ref_id: string; file_path: string; chapter_id: string; para_id: string }

/** Legacy tables are created by `database.ts` and may be missing in tests. */
function rows<T>(db: SqlDb, table: string, column: string, filePath?: string): T[] {
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", [table])) return [];
  return filePath === undefined ? db.all<T>(`SELECT * FROM ${table}`) : db.all<T>(`SELECT * FROM ${table} WHERE ${column} = ?`, [filePath]);
}

/** SQLite `datetime('now')` is UTC without a zone marker. */
function sqlTime(s: string | null): number {
  const t = Date.parse(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(s ?? "") ? `${s!.replace(" ", "T")}Z` : s ?? "");
  return Number.isFinite(t) ? t : 0;
}

const excerpt = (s: string) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= EXCERPT ? t : `${t.slice(0, EXCERPT).replace(/\s+\S*$/, "")}…`;
};

/** Position of `ref` in a parsed book; null if its chapter no longer exists. */
export function positionOf(book: BookContentV2, ref: Pick<ParaRef, "chapterId" | "paraId">): AnnotationPosition | null {
  const ch = book.chapters.find((c) => c.id === ref.chapterId);
  if (!ch) return null;
  const paraIndex = ch.paras.findIndex((p) => p.id === ref.paraId);
  return { chapterIndex: ch.index, paraIndex: Math.max(0, paraIndex), chapterTitle: ch.title };
}

export async function collectNotes(deps: NotesDeps, filePath?: string): Promise<NoteItem[]> {
  const { db } = deps;
  const annotations = rows<AnnotationRow>(db, "annotations", "file_path", filePath);
  const quotes = rows<QuoteRow>(db, "quotes", "filePath", filePath);
  const bookmarks = rows<BookmarkRow>(db, "bookmarks", "filePath", filePath);
  const anchors = new Map(rows<AnchorRow>(db, "para_anchors", "file_path", filePath).map((a) => [`${a.kind}:${a.ref_id}`, a]));
  const files = new Set<string>([...annotations.map((a) => a.file_path), ...quotes.map((q) => q.filePath), ...bookmarks.map((b) => b.filePath)]);

  const items = new Map(rows<{ filePath: string; title: string | null; author: string | null }>(db, "items", "filePath", filePath).map((i) => [i.filePath, i]));
  const quoteTitles = new Map(quotes.filter((q) => q.bookTitle).map((q) => [q.filePath, q.bookTitle!]));
  const books = new Map<string, BookContentV2>();
  for (const fp of files) {
    const unplaced = annotations.some((a) => a.file_path === fp && a.chapter_index === null);
    if (filePath === undefined && !unplaced) continue;
    const book = await deps.getBook(fp).catch(() => null); // file moved or unreadable: keep the notes
    if (!book) continue;
    if (filePath !== undefined) books.set(fp, book);
    for (const a of annotations) {
      if (a.file_path !== fp || a.chapter_index !== null) continue;
      const pos = positionOf(book, { chapterId: a.chapter_id, paraId: a.para_id });
      if (!pos) continue;
      a.chapter_index = pos.chapterIndex;
      a.para_index = pos.paraIndex;
      a.chapter_title = pos.chapterTitle;
      db.run("UPDATE annotations SET chapter_index = ?, para_index = ?, chapter_title = ? WHERE id = ?", [pos.chapterIndex, pos.paraIndex, pos.chapterTitle, a.id]);
    }
  }

  const meta = (fp: string) => ({
    filePath: fp,
    bookTitle: items.get(fp)?.title || quoteTitles.get(fp) || path.basename(fp).replace(/\.[^.]+$/, ""),
    author: items.get(fp)?.author ?? "",
  });
  /** Paragraph text and position of an anchor, from the parse when there is one. */
  const place = (fp: string, ref: ParaRef | null, chapterIndex: number, paraIndex: number, chapterTitle: string) => {
    const book = books.get(fp);
    const at = book && ref ? positionOf(book, ref) : null;
    const ch = book?.chapters[at?.chapterIndex ?? chapterIndex];
    const own = ref ? ch?.paras.findIndex((p) => p.id === ref.paraId) ?? -1 : -1;
    const index = own >= 0 ? own : paraIndex;
    // An anchor whose paragraph is gone keeps its place but never borrows another one's text.
    const para = own >= 0 || !ref ? ch?.paras[index] : undefined;
    return {
      ref: ref ?? (ch && para ? { filePath: fp, chapterId: ch.id, paraId: para.id } : null),
      chapterIndex: at?.chapterIndex ?? chapterIndex,
      chapterTitle: ch?.title || chapterTitle,
      paraIndex: index,
      paraText: para?.text ?? "",
    };
  };
  const anchorRef = (kind: "quote" | "bookmark", id: number): ParaRef | null => {
    const a = anchors.get(`${kind}:${id}`);
    return a ? { filePath: a.file_path, chapterId: a.chapter_id, paraId: a.para_id } : null;
  };

  const out: NoteItem[] = [];
  const groups = new Map<string, AnnotationRow[]>();
  for (const a of annotations) {
    const k = a.kind === "highlight" && a.group_id ? `${a.file_path}\n${a.group_id}` : `#${a.id}`;
    const g = groups.get(k);
    if (g) g.push(a);
    else groups.set(k, [a]);
  }
  for (const g of groups.values()) {
    g.sort((a, b) => (a.para_index ?? 0) - (b.para_index ?? 0) || a.id - b.id);
    const a = g[0];
    const isHighlight = a.kind === "highlight";
    const at = place(a.file_path, { filePath: a.file_path, chapterId: a.chapter_id, paraId: a.para_id }, a.chapter_index ?? 0, a.para_index ?? 0, a.chapter_title ?? "");
    const kind = isHighlight ? "highlight" : "note";
    const mark = `h${a.id}`;
    out.push({
      key: `${kind}:${a.id}`,
      kind,
      ids: g.map((r) => Number(r.id)),
      ...meta(a.file_path),
      chapterIndex: at.chapterIndex, chapterTitle: at.chapterTitle, paraIndex: at.paraIndex, offset: a.start_offset ?? 0,
      ref: at.ref && isHighlight ? { ...at.ref, mark } : at.ref,
      marks: isHighlight ? g.map((r) => `h${r.id}`) : [],
      text: isHighlight ? g.map((r) => r.quote ?? "").join("\n\n") : excerpt(at.paraText || (a.quote ?? "")),
      note: isHighlight ? g.map((r) => r.text ?? "").filter((t) => t.trim()).join("\n\n") : a.text ?? "",
      ...(isHighlight ? { color: isHighlightColor(a.color) ? a.color : DEFAULT_HIGHLIGHT_COLOR } : {}),
      createdAt: Number(a.created_at),
    });
  }
  for (const q of quotes) {
    const at = place(q.filePath, anchorRef("quote", q.id), Number(q.chapterIndex), Number(q.paragraphIndex), q.chapterTitle ?? "");
    const speaker = q.speaker && q.speaker !== "unknown" && q.speaker !== "narrator" ? q.speaker : undefined;
    out.push({
      key: `quote:${q.id}`, kind: "quote", ids: [Number(q.id)], ...meta(q.filePath),
      chapterIndex: at.chapterIndex, chapterTitle: at.chapterTitle, paraIndex: at.paraIndex,
      offset: at.paraText ? locateQuote(at.paraText, q.text)?.start ?? 0 : 0,
      ref: at.ref ? { ...at.ref, mark: `q${q.id}` } : null, marks: [`q${q.id}`],
      text: q.text, note: q.note ?? "", ...(speaker ? { speaker } : {}), createdAt: sqlTime(q.createdAt),
    });
  }
  for (const b of bookmarks) {
    const at = place(b.filePath, anchorRef("bookmark", b.id), Number(b.chapterIndex), Number(b.paragraphIndex), b.label ?? "");
    out.push({
      key: `bookmark:${b.id}`, kind: "bookmark", ids: [Number(b.id)], ...meta(b.filePath),
      chapterIndex: at.chapterIndex, chapterTitle: at.chapterTitle, paraIndex: at.paraIndex, offset: 0,
      ref: at.ref, marks: [], text: excerpt(at.paraText), note: "", createdAt: sqlTime(b.createdAt),
    });
  }
  return out.sort(compareNotes);
}

// ── Save ────────────────────────────────────────────────────────────────────

/**
 * Where to save. A bare name gets the extension; the dialog only asked about replacing the name as
 * typed, so if the full name is taken it opens again with that name.
 */
async function pickFile(senderId: number, options: SaveDialogOptions, ext: string): Promise<string | null> {
  for (let o = options; ;) {
    const p = await needIO().pickSavePath(senderId, o);
    if (!p || path.extname(p)) return p;
    const full = `${p}.${ext}`;
    if (!(await fs.access(full).then(() => true, () => false))) return full;
    o = { ...o, defaultPath: full };
  }
}

export async function exportNotes(deps: NotesDeps, senderId: number, req: NotesExportRequest, now: number = Date.now()): Promise<SaveResult> {
  const fmt = Object.prototype.hasOwnProperty.call(EXPORT_FORMATS, req?.format) ? EXPORT_FORMATS[req.format] : null;
  if (!fmt) throw new Error("book: unknown export format");
  if (req.filePath !== undefined && (typeof req.filePath !== "string" || !req.filePath)) throw new Error("book: filePath must be a string");
  const items = await collectNotes(deps, req.filePath);
  if (items.length === 0) return { saved: false, count: 0 };
  const name = req.filePath === undefined ? "Codex reading notes" : `${safeFileName(items[0].bookTitle)} – notes`;
  const file = await pickFile(senderId, {
    title: "Export notes",
    defaultPath: `${name}.${fmt.extension}`,
    filters: [{ name: fmt.label, extensions: [fmt.extension] }],
  }, fmt.extension);
  if (!file) return { saved: false, count: items.length };
  await fs.writeFile(file, formatNotes(items, req.format, now), "utf8");
  return { saved: true, path: file, count: items.length };
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_PNG = 40 * 1024 * 1024;

export function pngBuffer(data: unknown): Buffer {
  if (!(data instanceof Uint8Array) || data.byteLength > MAX_PNG) throw new Error("book: a PNG image is required");
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (!buf.subarray(0, 8).equals(PNG_SIGNATURE)) throw new Error("book: a PNG image is required");
  return buf;
}

export async function saveCard(senderId: number, png: unknown, suggestedName: unknown): Promise<SaveResult> {
  const data = pngBuffer(png);
  const file = await pickFile(senderId, {
    title: "Save share card",
    defaultPath: `${safeFileName(typeof suggestedName === "string" ? suggestedName : "", "Quote")}.png`,
    filters: [{ name: "PNG image", extensions: ["png"] }],
  }, "png");
  if (!file) return { saved: false };
  await fs.writeFile(file, data);
  return { saved: true, path: file };
}

export function copyCard(png: unknown): void {
  needIO().copyImage(pngBuffer(png));
}
