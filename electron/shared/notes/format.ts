/**
 * Notes → Markdown / CSV / JSON, plus the Notebook's order and filters.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import { HIGHLIGHT_COLOR_LABELS, NOTE_KIND_LABELS, type HighlightColor, type NoteItem, type NoteKind, type NotesExportFormat } from "./types";

// ── Order and filters ───────────────────────────────────────────────────────

const KIND_ORDER: Record<NoteKind, number> = { bookmark: 0, highlight: 1, quote: 2, note: 3 };

/** Reading order inside a book; books by title. */
export function compareNotes(a: NoteItem, b: NoteItem): number {
  if (a.filePath !== b.filePath) {
    return a.bookTitle.localeCompare(b.bookTitle) || (a.filePath < b.filePath ? -1 : 1);
  }
  return (
    a.chapterIndex - b.chapterIndex || a.paraIndex - b.paraIndex || a.offset - b.offset ||
    KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.createdAt - b.createdAt || (a.ids[0] ?? 0) - (b.ids[0] ?? 0)
  );
}

export interface NoteFilter {
  /** "note" also matches highlights and quotes the reader wrote a note on. */
  kind: NoteKind | "all";
  color: HighlightColor | null;
  query: string;
}

const fold = (s: string) => s.normalize("NFKD").replace(/\p{M}+/gu, "").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').toLowerCase();

export function filterNotes(items: readonly NoteItem[], f: NoteFilter): NoteItem[] {
  const words = fold(f.query).split(/\s+/).filter(Boolean);
  return items.filter((n) => {
    if (f.kind === "note" ? n.kind !== "note" && !n.note.trim() : f.kind !== "all" && n.kind !== f.kind) return false;
    if (f.color && n.color !== f.color) return false;
    if (words.length === 0) return true;
    const hay = fold(`${n.text}\n${n.note}\n${n.chapterTitle}\n${n.speaker ?? ""}`);
    return words.every((w) => hay.includes(w));
  });
}

// ── Grouping ────────────────────────────────────────────────────────────────

export interface NoteChapterGroup { chapterIndex: number; title: string; items: NoteItem[] }
export interface NoteBookGroup { filePath: string; title: string; author: string; count: number; chapters: NoteChapterGroup[] }

export const chapterNameOf = (n: Pick<NoteItem, "chapterIndex" | "chapterTitle">) =>
  n.chapterTitle.trim() || `Chapter ${n.chapterIndex + 1}`;

export function groupByChapter(items: readonly NoteItem[]): NoteChapterGroup[] {
  const out: NoteChapterGroup[] = [];
  for (const n of items) {
    const last = out[out.length - 1];
    if (last && last.chapterIndex === n.chapterIndex) last.items.push(n);
    else out.push({ chapterIndex: n.chapterIndex, title: chapterNameOf(n), items: [n] });
  }
  return out;
}

export function groupByBook(items: readonly NoteItem[]): NoteBookGroup[] {
  const byFile = new Map<string, NoteItem[]>();
  for (const n of [...items].sort(compareNotes)) {
    const list = byFile.get(n.filePath);
    if (list) list.push(n);
    else byFile.set(n.filePath, [n]);
  }
  return Array.from(byFile, ([filePath, list]) => ({
    filePath,
    title: list[0].bookTitle || "Untitled",
    author: list[0].author,
    count: list.length,
    chapters: groupByChapter(list),
  }));
}

const isoOf = (ms: number) => (ms > 0 && Number.isFinite(ms) && ms < 8.64e15 ? new Date(ms).toISOString() : "");

// ── Markdown ────────────────────────────────────────────────────────────────

/** Escape what Markdown would otherwise read as markup, leaving ordinary prose untouched. */
export function escapeMarkdown(s: string): string {
  return s
    .replace(/[\\`*_[\]<>~]/g, "\\$&")
    .replace(/&(?=#?\w+;)/g, "\\&")
    .replace(/^(\s*)([#+-])(?=\s|#|-|$)/gm, "$1\\$2")
    .replace(/^(\s*\d+)([.)])(?=\s|$)/gm, "$1\\$2")
    .replace(/^(\s*)(=+\s*)$/gm, "$1\\$2");
}

const normalizeLines = (s: string) => s.replace(/\r\n?/g, "\n").trim();
const inline = (s: string) => escapeMarkdown(s.replace(/\s+/g, " ").trim());
const quoteBlock = (s: string) =>
  escapeMarkdown(normalizeLines(s)).split("\n").map((l) => (l.trim() ? `> ${l.trim()}` : ">")).join("\n");

function noteToMarkdown(n: NoteItem): string {
  const out: string[] = [];
  if (n.kind === "bookmark") {
    out.push(n.text.trim() ? `**Bookmark:** ${inline(n.text)}` : "**Bookmark**");
  } else {
    if (n.text.trim()) out.push(quoteBlock(n.text));
    const label = n.kind === "highlight" && n.color ? `${HIGHLIGHT_COLOR_LABELS[n.color]} highlight` : NOTE_KIND_LABELS[n.kind];
    const day = isoOf(n.createdAt).slice(0, 10);
    out.push(`*${[label, n.speaker ? inline(n.speaker) : "", day].filter(Boolean).join(" · ")}*`);
  }
  if (n.note.trim()) out.push(`**Note:** ${escapeMarkdown(normalizeLines(n.note))}`);
  return out.join("\n\n");
}

export function notesToMarkdown(items: readonly NoteItem[]): string {
  const books = groupByBook(items);
  const many = books.length > 1;
  const h = (level: number, text: string) => `${"#".repeat(level)} ${inline(text)}`;
  const parts: string[] = many ? ["# Reading notes"] : [];
  for (const b of books) {
    parts.push(h(many ? 2 : 1, b.title));
    if (b.author) parts.push(`by ${inline(b.author)}`);
    for (const c of b.chapters) {
      parts.push(h(many ? 3 : 2, c.title));
      for (const n of c.items) parts.push(noteToMarkdown(n));
    }
  }
  return parts.length ? parts.join("\n\n") + "\n" : "";
}

// ── CSV ─────────────────────────────────────────────────────────────────────

/**
 * One CSV text cell (RFC 4180, always quoted). A cell a spreadsheet would run as a formula
 * (`=`, `+`, `-`, `@`, their full-width forms, or a leading control character) gets a leading
 * apostrophe, which spreadsheets show as plain text.
 */
export function csvCell(value: string): string {
  const s = value.replace(/\0/g, "");
  const risky = /^[\t\r\n]/.test(s) || /^[\s\u200b\ufeff]*[=+\-@\uff1d\uff0b\uff0d\uff20]/.test(s);
  return `"${(risky ? "'" + s : s).replace(/"/g, '""')}"`;
}

const CSV_HEADER = ["Book", "Author", "Chapter number", "Chapter", "Type", "Colour", "Passage", "Note", "Speaker", "Created"];

export function notesToCsv(items: readonly NoteItem[]): string {
  const rows = [CSV_HEADER.map(csvCell).join(",")];
  for (const n of [...items].sort(compareNotes)) {
    rows.push([
      csvCell(n.bookTitle), csvCell(n.author), String(n.chapterIndex + 1), csvCell(chapterNameOf(n)),
      csvCell(NOTE_KIND_LABELS[n.kind]), csvCell(n.color ? HIGHLIGHT_COLOR_LABELS[n.color] : ""),
      csvCell(n.text), csvCell(n.note), csvCell(n.speaker ?? ""), csvCell(isoOf(n.createdAt)),
    ].join(","));
  }
  return rows.join("\r\n") + "\r\n";
}

// ── JSON ────────────────────────────────────────────────────────────────────

/** Local file paths are left out on purpose: an export is made to be shared. */
export function notesToJson(items: readonly NoteItem[], exportedAt: number): string {
  const books = groupByBook(items).map((b) => ({
    title: b.title,
    author: b.author,
    notes: b.chapters.flatMap((c) => c.items.map((n) => ({
      type: n.kind,
      ...(n.color ? { color: n.color } : {}),
      chapter: { number: n.chapterIndex + 1, title: chapterNameOf(n) },
      passage: n.text,
      note: n.note,
      ...(n.speaker ? { speaker: n.speaker } : {}),
      createdAt: isoOf(n.createdAt) || null,
      ...(n.ref ? { anchor: { chapterId: n.ref.chapterId, paraId: n.ref.paraId } } : {}),
    }))),
  }));
  return JSON.stringify({ app: "Codex", version: 1, exportedAt: isoOf(exportedAt), books }, null, 2) + "\n";
}

// ── Files ───────────────────────────────────────────────────────────────────

export const EXPORT_FORMATS: Record<NotesExportFormat, { label: string; extension: string }> = {
  markdown: { label: "Markdown", extension: "md" },
  csv: { label: "CSV spreadsheet", extension: "csv" },
  json: { label: "JSON", extension: "json" },
};

export function formatNotes(items: readonly NoteItem[], format: NotesExportFormat, exportedAt: number): string {
  switch (format) {
    case "markdown": return notesToMarkdown(items);
    // The BOM makes Excel read curly quotes and accents as UTF-8.
    case "csv": return "\ufeff" + notesToCsv(items);
    case "json": return notesToJson(items, exportedAt);
  }
}

/** A suggested file name that is valid on Windows, macOS and Linux (no path separators). */
export function safeFileName(name: string, fallback = "Untitled"): string {
  const clean = name
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, 80)
    .trim();
  if (!clean) return fallback;
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) ? `${clean}_` : clean;
}
