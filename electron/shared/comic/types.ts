/**
 * Comic / manga reader contracts, shared by main (`electron/book/comic-*.ts`) and the renderer
 * (`src/app/reader/comic/*`).
 *
 * PURE: no `electron`, Node or DOM imports.
 */

/** Custom scheme that serves one page image at a time: `codex-page://<bookId>/<index>`. */
export const COMIC_PAGE_SCHEME = "codex-page";

/** Formats (without the dot) that open in the comic reader. */
export const IMAGE_FORMAT_RE = /^(cbz|cbr)$/i;

export interface ComicPageInfo {
  url: string;
  /** Path inside the archive. */
  name: string;
  /** Pixel size from the image header; 0 when not known yet (see `ComicManifest.sizesPending`). */
  width: number;
  height: number;
}

export interface ComicSection {
  title: string;
  /** 0-based index of the first page. */
  start: number;
  count: number;
}

export interface ComicManifest {
  bookId: string;
  pages: ComicPageInfo[];
  /** Chapter folders of the archive, or runs of 20 pages. Cover every page, in order. */
  sections: ComicSection[];
  /** Reading direction from ComicInfo.xml, when the file says so. */
  direction?: ComicDirection;
  /** RAR pages are only measured once unpacked: ask `book:comic:sizes`. */
  sizesPending: boolean;
}

/** `strip` is the webtoon mode: one continuous vertical column. */
export type ComicLayout = "single" | "double" | "strip";
export type ComicDirection = "ltr" | "rtl";
export type ComicFit = "page" | "width" | "height" | "original";

/** How a series is read. Saved once per series. */
export interface ComicView {
  layout: ComicLayout;
  direction: ComicDirection;
  fit: ComicFit;
  /** Double page: the first page stands alone, so later spreads line up. */
  coverAlone: boolean;
  /** Strip: column width as a percentage of the window. */
  stripWidth: number;
  /** Strip: space between pages. */
  stripGap: boolean;
}

export interface ComicOpenResult {
  manifest: ComicManifest;
  /** The series' saved view, or null when it has never been changed. */
  view: ComicView | null;
  /** The direction last picked for any series: the starting point for a new one. */
  lastDirection: ComicDirection | null;
}

export type ComicPageSize = Pick<ComicPageInfo, "width" | "height">;

// ── Translation (`comic.translate`) ─────────────────────────────────────────

export type ComicLineKind = "speech" | "thought" | "narration" | "sound" | "sign";

export interface ComicTranslateInput {
  filePath: string;
  /** `ComicPage.url`: it carries the file's stamp, so a replaced file is never answered from the cache. */
  url: string;
  /** 0-based page of the archive. */
  page: number;
  direction: ComicDirection;
  bookTitle?: string;
}

export interface ComicLine {
  kind: ComicLineKind;
  original: string;
  text: string;
  speaker?: string;
}

export interface ComicTranslateOutput {
  lang: string;
  sourceLang?: string;
  /** In reading order; empty for a page without text. */
  lines: ComicLine[];
}
