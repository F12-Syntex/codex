/**
 * Comic page order, sections and spreads.
 *
 * PURE: no `electron`, Node or DOM imports.
 */

import type { ComicDirection, ComicFit, ComicLayout, ComicManifest, ComicPageSize, ComicSection, ComicView } from "./types";

// ── Page order ──────────────────────────────────────────────────────────────

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const stripExt = (name: string) => name.replace(/\.[^.]*$/, "");

/**
 * Reading order of archive paths: numbers compare as numbers (2 before 10), folder by folder, and
 * loose files (usually the cover) come before the chapter folders next to them.
 */
export function comparePagePaths(a: string, b: string): number {
  const pa = a.split(/[\\/]+/).filter(Boolean);
  const pb = b.split(/[\\/]+/).filter(Boolean);
  for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
    const fileA = i === pa.length - 1;
    const fileB = i === pb.length - 1;
    if (fileA !== fileB) return fileA ? -1 : 1;
    // Without the extension, "10" sorts before "10.5".
    const c = collator.compare(fileA ? stripExt(pa[i]) : pa[i], fileB ? stripExt(pb[i]) : pb[i]);
    if (c !== 0) return c;
  }
  return pa.length - pb.length || (a < b ? -1 : a > b ? 1 : 0);
}

const PAGE_RE = /\.(jpe?g|jfif|png|webp|gif|avif|bmp|svg)$/i;

/** An image that is a page, not macOS or thumbnail litter. */
export function isPagePath(name: string): boolean {
  if (!PAGE_RE.test(name)) return false;
  return !name.split(/[\\/]+/).some((s) => s.startsWith(".") || s === "__MACOSX");
}

const PAGES_PER_SECTION = 20;

/** Chapter folders when the archive has several; otherwise runs of 20 pages. */
export function buildSections(names: readonly string[]): ComicSection[] {
  const folderOf = (n: string) => n.split(/[\\/]+/).filter(Boolean).slice(0, -1);
  const groups: { folder: string[]; start: number; count: number }[] = [];
  names.forEach((n, i) => {
    const folder = folderOf(n);
    const last = groups[groups.length - 1];
    if (last && last.folder.join("/") === folder.join("/")) last.count++;
    else groups.push({ folder, start: i, count: 1 });
  });
  if (groups.length > 1) {
    return groups.map((g) => ({ title: g.folder[g.folder.length - 1] ?? "Opening pages", start: g.start, count: g.count }));
  }
  if (names.length <= PAGES_PER_SECTION) return names.length ? [{ title: "All pages", start: 0, count: names.length }] : [];
  const out: ComicSection[] = [];
  for (let i = 0; i < names.length; i += PAGES_PER_SECTION) {
    const count = Math.min(PAGES_PER_SECTION, names.length - i);
    out.push({ title: count > 1 ? `Pages ${i + 1}–${i + count}` : `Page ${i + 1}`, start: i, count });
  }
  return out;
}

export function sectionIndexOf(sections: readonly ComicSection[], page: number): number {
  for (let i = sections.length - 1; i > 0; i--) if (page >= sections[i].start) return i;
  return 0;
}

// ── Spreads ─────────────────────────────────────────────────────────────────

/** A scan of two facing pages, already joined. */
export function isWidePage(p: ComicPageSize): boolean {
  return p.width > 0 && p.width > p.height * 1.1;
}

/**
 * Pages shown together, in READING order (the view mirrors a pair for right-to-left). A wide page
 * always stands alone.
 */
export function buildSpreads(pages: readonly ComicPageSize[], opts: { double: boolean; coverAlone: boolean }): number[][] {
  if (!opts.double) return pages.map((_, i) => [i]);
  const out: number[][] = [];
  for (let i = 0; i < pages.length; i++) {
    const alone = isWidePage(pages[i]) || (i === 0 && opts.coverAlone) || i === pages.length - 1 || isWidePage(pages[i + 1]);
    if (alone) out.push([i]);
    else out.push([i, ++i]);
  }
  return out;
}

export function spreadIndexOf(spreads: readonly number[][], page: number): number {
  const i = spreads.findIndex((s) => s.includes(page));
  return i < 0 ? 0 : i;
}

// ── View settings ───────────────────────────────────────────────────────────

const LAYOUTS: readonly ComicLayout[] = ["single", "double", "strip"];
const DIRECTIONS: readonly ComicDirection[] = ["ltr", "rtl"];
const FITS: readonly ComicFit[] = ["page", "width", "height", "original"];

export const STRIP_WIDTH = { min: 30, max: 100, step: 5 } as const;

export const DEFAULT_COMIC_VIEW: ComicView = {
  layout: "single", direction: "ltr", fit: "page", coverAlone: true, stripWidth: 60, stripGap: false,
};

/** Most measured pages are far taller than a printed page. */
export function looksLikeWebtoon(pages: readonly ComicPageSize[]): boolean {
  const known = pages.filter((p) => p.width > 0 && p.height > 0);
  return known.length > 0 && known.filter((p) => p.height / p.width > 2.2).length > known.length / 2;
}

/** Where a series starts before the reader has touched its settings. */
export function initialComicView(manifest: Pick<ComicManifest, "pages" | "direction">, lastDirection: ComicDirection | null): ComicView {
  return {
    ...DEFAULT_COMIC_VIEW,
    layout: looksLikeWebtoon(manifest.pages) ? "strip" : "single",
    direction: manifest.direction ?? lastDirection ?? DEFAULT_COMIC_VIEW.direction,
  };
}

/** Validates stored or received settings; null when `raw` isn't an object. */
export function normalizeComicView(raw: unknown): ComicView | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  const pick = <T,>(x: unknown, list: readonly T[], fallback: T): T => (list.includes(x as T) ? (x as T) : fallback);
  const d = DEFAULT_COMIC_VIEW;
  const width = typeof v.stripWidth === "number" && Number.isFinite(v.stripWidth) ? v.stripWidth : d.stripWidth;
  return {
    layout: pick(v.layout, LAYOUTS, d.layout),
    direction: pick(v.direction, DIRECTIONS, d.direction),
    fit: pick(v.fit, FITS, d.fit),
    coverAlone: typeof v.coverAlone === "boolean" ? v.coverAlone : d.coverAlone,
    stripWidth: Math.min(STRIP_WIDTH.max, Math.max(STRIP_WIDTH.min, Math.round(width))),
    stripGap: typeof v.stripGap === "boolean" ? v.stripGap : d.stripGap,
  };
}
