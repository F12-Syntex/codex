/**
 * Text pipeline contracts (owner: WS-C). FROZEN at the end of Phase 0: additive changes only.
 *
 * PURE: no `electron`, Node or DOM imports. Imported by main (electron tsconfig) and by the
 * renderer through the `@shared/*` path alias.
 *
 * Fixed layer order (AI_AUDIT §4.5):
 *   0 source → 1 rewrite → 2 format (+ game elements) → 3 sanitize → 4 lexicon → 5 annotate → 6 decorate → 7 project
 *
 * Everything derived from book text is anchored by stable ids (`ChapterId`, `ParaId`), never by
 * array index. A layer may only replace a paragraph's html, drop it, or merge it into another
 * paragraph; it may never reorder or insert paragraphs.
 */

import type { HighlightColor } from "../notes/types";
import type { GameProfile } from "./game";
import type { SanitizeSink } from "./links";

export type HighlightTone = "quote" | "vocab" | HighlightColor;

// ── Identity ────────────────────────────────────────────────────────────────

/**
 * Stable paragraph id: `"p" + base36(fnv1a64(normalize(text) + "|" + kind)) + "." + occurrence`.
 * `occurrence` disambiguates identical paragraphs inside one chapter (0-based, in document order).
 * Survives re-parse as long as the parser's splitting logic (`parserVersion`) is unchanged.
 */
export type ParaId = string;

/** Stable chapter id: `"c" + base36(fnv1a64(spineHref || `${index}`))`. Survives re-parse. */
export type ChapterId = string;

/** A fully-qualified paragraph anchor. Every persisted anchor (comment, quote, bookmark, read mark,
 *  branch point, TTS position, citation) is a `ParaRef`, resolved with `resolveAnchor`. */
export interface ParaRef {
  filePath: string;
  chapterId: ChapterId;
  paraId: ParaId;
  /** `data-hl-id` of a mark inside the paragraph. A reveal lands on the page showing the mark
   *  (a long paragraph can start a page earlier). */
  mark?: string;
}

// ── Layer 0: source ─────────────────────────────────────────────────────────

export type SourceParaKind = "text" | "image" | "heading" | "rule" | "block";

export interface SourcePara {
  id: ParaId;
  /** 0-based position in the chapter's source order. Informational only; never persist it. */
  index: number;
  kind: SourceParaKind;
  /** Sanitized (`book` policy) html. Plain-text sources are escaped and wrapped in `<p>`. */
  html: string;
  /** Visible plain text of `html` (no tags, entities decoded). AI inputs use this, pre-lexicon. */
  text: string;
  /** (Additive) Footnote, cross-reference and external links, resolved by the parser. Kept beside
   *  the html, never in it, so ids and `sourceHash` don't depend on them (`links.ts`). */
  links?: ParaLink[];
}

/** A position inside a paragraph: `at` counts visible non-whitespace characters (`links.ts`). */
export interface LinkTarget {
  chapterId: ChapterId;
  paraId: ParaId;
  at: number;
}

/** `start`/`end` use the same units as `LinkTarget.at`; `label` is the text between them. */
export type ParaLink = { start: number; end: number; label: string } & (
  | { kind: "note"; target: LinkTarget; noteEnd: { paraId: ParaId; at: number } }
  /** `back`: from a note to its reference. `ref`: any other place in the book. */
  | { kind: "ref" | "back"; target: LinkTarget }
  /** Validated http(s) only (`safeExternalUrl`). */
  | { kind: "external"; url: string }
);

export interface SourceChapter {
  id: ChapterId;
  /** 0-based spine index. Display labels come from `shared/pipeline/classify.ts`, not from this. */
  index: number;
  title: string;
  /** Hash over the chapter's paragraph ids and html; artifacts record it to detect staleness. */
  sourceHash: string;
  paras: SourcePara[];
}

export interface TocEntry {
  label: string;
  chapterIndex: number;
  /** Present once the parser emits ids (WS-C Phase 1). */
  chapterId?: ChapterId;
}

/** Result of `book:content`. The format is resolved in main; renderers never guess it. */
export interface BookContentV2 {
  /** Stable per-file id (hash of the file path); not the library row id. */
  bookId: string;
  /** Bump whenever paragraph splitting changes; ParaIds are only stable within one version. */
  parserVersion: number;
  isImageBook: boolean;
  toc: TocEntry[];
  chapters: SourceChapter[];
  /** Pass-through of the legacy `BookContent` presentation hints. */
  fontFamily?: string;
  fontSizePx?: number;
  css?: string;
}

/** Result of `book:outline`: a book's chapters without their text. */
export interface BookOutline extends Omit<BookContentV2, "chapters"> {
  /** The book uses game elements (`gameProfile`). */
  usesGame: boolean;
  chapters: ChapterOutline[];
}

export interface ChapterOutline extends Omit<SourceChapter, "paras"> {
  /** First paragraph ("" in an empty chapter). */
  paraId: ParaId;
  words: number;
  /** Length of its text. */
  chars: number;
}

// ── Layer 1: rewrite (polish | concise) ─────────────────────────────────────

/** Keyed by SOURCE ParaId, strictly 1:1. A dropped paragraph is explicit, never a missing key. */
export type RewriteEntry = { html: string } | { dropped: true };

/** Labels and one-line descriptions: `reading-modes.ts`. */
export type RewriteMode = "polish" | "clean" | "concise" | "brief";

export interface RewriteLayer {
  mode: RewriteMode;
  /** Hash of this layer's content; the format layer records it as `baseHash`. */
  artifactHash: string;
  /** `SourceChapter.sourceHash` the layer was produced from; mismatch → stale. */
  sourceHash: string;
  paras: Record<ParaId, RewriteEntry>;
}

// ── Layer 2: format (markup only) ───────────────────────────────────────────

/** Markup-only. Text must be preserved (validated in main). Keys absent → paragraph unchanged. */
export type FormatEntry =
  /** `pinned`: the reader asked for this look (style dictionary), so game cards don't replace it. */
  | { html: string; pinned?: boolean }
  | { mergedInto: ParaId };

export interface FormatLayer {
  artifactHash: string;
  /** What the layer was applied on top of. */
  base: "source" | "rewrite";
  /** `sourceHash` (base "source") or the rewrite layer's `artifactHash` (base "rewrite").
   *  If it does not match the current base, the layer is stale and must be ignored. */
  baseHash: string;
  paras: Record<ParaId, FormatEntry>;
}

// ── Layer 4: lexicon (word replacements) ────────────────────────────────────

export type LexiconScope = "display" | "speech" | "both";

export interface LexiconEntry {
  from: string;
  to: string;
  scope: LexiconScope;
  /** "smart": whole-word, case-preserving (god→ascendant, God→Ascendant, GOD→ASCENDANT).
   *  "exact": case-sensitive literal match. */
  match: "smart" | "exact";
}

export interface Lexicon {
  /** Changes whenever entries change; part of `RenderedChapter.variantKey`. */
  version: string;
  entries: LexiconEntry[];
}

// ── Layers 5–6: annotate + decorate ─────────────────────────────────────────

/** An entity that may be highlighted. Callers pass only entities ≤ frontier. */
export interface EntityMatcher {
  id: string;
  /** Raw name plus aliases (pre-lexicon; the pipeline applies the display lexicon to them). */
  names: string[];
  color: string;
  type: string;
}

/** Offsets are UTF-16 code-unit offsets into `RenderedPara.text` (visible, post-lexicon). */
export type Annotation =
  | { kind: "entity"; paraId: ParaId; start: number; end: number; entityId: string; color: string }
  | {
      kind: "highlight"; paraId: ParaId; quote: string; id: string;
      /** A named colour is a reader's own highlight; "quote" and "vocab" are quiet marks. */
      tone: HighlightTone;
      /** Offset of the quote in the paragraph's text when it was made: picks the right one of
       *  several identical phrases. */
      near?: number;
      /** The reader wrote a note on it. */
      noted?: boolean;
    }
  | { kind: "search"; paraId: ParaId; start: number; end: number };

/** Block-level decorations rendered as attributes on the paragraph element. */
export interface BlockMarker {
  paraId: ParaId;
  comments?: { ai: number; user: number };
  bookmark?: boolean;
  branchPoint?: boolean;
  readMark?: boolean;
}

// ── Layer 7: projections ────────────────────────────────────────────────────

/** One spoken word. `start`/`end` index into `RenderedPara.speech.text`; `domWord` is the index
 *  of the matching word in `tokenizeVisible(RenderedPara.html).words` (for highlighting). */
export interface SpeechToken {
  start: number;
  end: number;
  domWord: number;
}

export interface RenderedPara {
  /** Id of the source paragraph this rendered paragraph represents. */
  id: ParaId;
  sourceIndex: number;
  /** True when the paragraph is dropped (rewrite) or merged into another (format). */
  hidden: boolean;
  mergedInto?: ParaId;
  /** Source paragraphs folded into this one (itself first), for anchor resolution. */
  covers: ParaId[];
  /** sanitized → lexicon(display) → decorated. Safe to render with innerHTML. */
  html: string;
  /** Visible text (post display-lexicon). Used for matching, search and the speed reader. */
  text: string;
  /** Speech-scope lexicon applied, `[data-tts-skip]` subtrees excluded. Null for hidden/image. */
  speech: { text: string; tokens: SpeechToken[] } | null;
  /** (Additive, WS-C Phase 1) Source paragraph kind, so renderers can special-case images. */
  kind?: SourceParaKind;
  /** (Additive, WS-C Phase 1) Block markers for this para (merged/dropped paras fold into their
   *  host). Renderers turn them into attributes on the paragraph element. */
  marker?: BlockMarker;
}

export interface RenderedChapter {
  chapterId: ChapterId;
  /** hash(sourceHash, rewrite/format artifactHash, lexicon.version, game elements on). Changes ⇒ re-render; TTS
   *  finishes the current paragraph and resumes at `resolveAnchor(new, currentParaId) + 1`. */
  variantKey: string;
  /** Same order and length as `SourceChapter.paras`. */
  paras: RenderedPara[];
  /** Indices into `paras` with `hidden === false`, in order. */
  visible: number[];
  byId: Record<ParaId, number>;
}

export interface BuildOptions {
  rewrite?: RewriteLayer | null;
  format?: FormatLayer | null;
  lexicon: Lexicon;
  /** Lay out game elements (`game.ts`): the book's profile, or null when switched off,
   *  which also takes out the cards AI formatting drew. */
  game?: GameProfile | null;
  entities?: EntityMatcher[];
  annotations?: Annotation[];
  blocks?: BlockMarker[];
}

/** Sanitizer policies: `book` for parsed source html, `ai-format` for AI-produced markup. */
export type SanitizePolicy = "book" | "ai-format";

/** One Edge-TTS word boundary (as returned by `tts:synthesize`). Offsets are in the TTS unit. */
export interface SpeechBoundary {
  text: string;
  offset: number;
  duration: number;
}

// ── Function signatures implemented by WS-C (shared/pipeline/*.ts) ──────────
// Declared as types (not `declare function`) so this file stays runtime-free. Implementations
// must be assignable to these, e.g. `export const buildChapter: BuildChapterFn = (src, o) => …`.

/** `shared/pipeline/build.ts`. Pure and deterministic. */
export type BuildChapterFn = (src: SourceChapter, opts: BuildOptions) => RenderedChapter;

/** `shared/pipeline/build.ts`. Equal to `buildChapter(src, opts).variantKey` without building. */
export type VariantKeyOfFn = (src: SourceChapter, opts: Pick<BuildOptions, "rewrite" | "format" | "lexicon" | "game">) => string;

/** `shared/pipeline/build.ts`. Index into `ch.paras` of the rendered para showing `paraId`:
 *  follows `mergedInto`; dropped → next visible (or last visible); unknown id → -1. */
export type ResolveAnchorFn = (ch: RenderedChapter, paraId: ParaId) => number;

/** `shared/pipeline/speech.ts`. Visible words of `html`, skipping `[data-tts-skip]` subtrees. */
export type TokenizeVisibleFn = (html: string) => { text: string; words: { start: number; end: number }[] };

/** `shared/pipeline/speech.ts`. For each boundary i, the token index j it corresponds to (-1 if none). */
export type AlignBoundariesFn = (tokens: SpeechToken[], speechText: string, boundaries: SpeechBoundary[]) => number[];

/** `shared/pipeline/sanitize.ts`. Allowlist sanitizer; tokenizer-based, no DOM. Default policy "book". */
export type SanitizeHtmlFn = (html: string, policy?: SanitizePolicy, sink?: SanitizeSink) => string;

/** `shared/pipeline/lexicon.ts`. Replaces in text nodes only. */
export type ApplyLexiconFn = (html: string, lex: Lexicon, scope: "display" | "speech") => string;

/** Whether a stored layer could be applied to the current source (see `applyLayers`). */
export type LayerState = "none" | "applied" | "stale" | "hidden";

// ── Anchored user data (additive, WS-C Phase 2c) ────────────────────────────

/** A user annotation (`annotations` table), anchored by ParaRef. AI comments are artifacts. */
export interface BookAnnotation {
  id: number;
  filePath: string;
  chapterId: ChapterId;
  paraId: ParaId;
  kind: "comment" | "highlight";
  author: "user";
  text: string;
  /** Paragraph text (or the highlighted words) at creation time, for re-anchoring after re-parse. */
  quote: string;
  createdAt: number;
  /** Highlights only. `text` is the note written on it ("" = none). */
  color?: HighlightColor;
  /** Offset of `quote` in the paragraph's visible text when it was made. */
  startOffset?: number;
  /** Shared by the rows of one highlight that spans several paragraphs. */
  groupId?: string;
}

export interface NewBookAnnotation {
  filePath: string;
  chapterId: ChapterId;
  paraId: ParaId;
  kind: "comment" | "highlight";
  text?: string;
  quote?: string;
  color?: HighlightColor;
  startOffset?: number;
  groupId?: string;
  /** Undo of a delete puts the row back with its original time. */
  createdAt?: number;
}

/** `text` edits a comment or a highlight's note; `color` applies to highlights only. */
export interface AnnotationPatch {
  text?: string;
  color?: HighlightColor;
}

/** Rows kept in legacy tables (`quotes`, `bookmarks`) get their ParaRef from `para_anchors`. */
export type AnchorKind = "quote" | "bookmark";

export interface BookAnchor {
  kind: AnchorKind;
  /** The legacy row id (as a string). */
  refId: string;
  filePath: string;
  chapterId: ChapterId;
  paraId: ParaId;
  /** Quote text (quotes) used to re-anchor and to highlight the passage. */
  quote?: string;
}
