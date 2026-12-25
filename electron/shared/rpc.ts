/**
 * Renderer ⇄ main RPC contract. FROZEN at the end of Phase 0: additive changes only, announced to
 * all streams.
 *
 * PURE: no `electron`, Node or DOM imports.
 *
 * - Renderer: `window.electronAPI.rpc(channel, ...args)` (typed via `src/types/electron.d.ts`), or the
 *   per-area wrappers in `src/lib/{ai,knowledge,assistant,book}/bridge.ts`.
 * - Main: each area registers its channels with `ctx.handle(channel, fn)` from `electron/ipc/context.ts`,
 *   which type-checks the handler against this map.
 *
 * Signatures are written synchronously; the renderer always receives a Promise of the return type
 * and main handlers may return either the value or a Promise of it. All arguments and results must
 * be structured-cloneable (no functions, class instances or AbortSignals).
 */

import type {
  AISettings, BookAIPrefs, BookAIStatus, BulkRequest, BulkStatus, CacheSelector, CacheStats,
  CancelSelector, ChapterArtifacts, ArtifactKind, ChapterStatus, EnsureRequest, JobResult, JobSpec,
  JobTicket, ModelInfo, Priority, PublicAISettings, StyleDictionary, UsageSummary, AIEvent, AIHealthStatus,
} from "./ai/types";
import type {
  ApplyResult, EntityIndexItem, EntityMentions, EntitySnapshot, Frontier, KnowledgeContext, KnowledgeContextRequest,
  ReadingPosition, RecapStatus, SceneRequest, SceneSnapshot, SearchHit, WikiEdit, WikiSnapshot,
} from "./knowledge/types";
import type {
  AnchorKind, AnnotationPatch, BookAnchor, BookAnnotation, BookContentV2, BookOutline, SourceChapter, ChapterId, Lexicon, LexiconEntry, NewBookAnnotation, ParaId, ParaRef,
} from "./pipeline/types";
import type {
  AssistantMessage, AssistantMode, AssistantSeed, AssistantThread, CreateBranchRequest, NewVocabItem, SimBranch, SimSegment,
  VocabFilter, VocabGrade, VocabItem, VocabStats,
  DigestSources, NewQuizCard, QuizCard, QuizOverview, QuizResultInput, SeriesPlan, SeriesPosition,
} from "./assistant/types";

import type { FindRequest, FindResult } from "./find/types";
import type { ComicOpenResult, ComicPageSize, ComicView } from "./comic/types";

export type { CancelSelector } from "./ai/types";
import type { LibraryEvent, LibraryRpcMap } from "./library/types";
import type { NoteItem, NotesExportRequest, SaveResult } from "./notes/types";
import type { LibraryFilesEvent, LibraryFilesRpcMap } from "./library/files";
import type { StatsRpcMap } from "./stats/types";
import type { SpeechRpcMap } from "./speech/types";
import type { PaidVoiceRpcMap } from "./tts/voices";
import type { SearchRpcMap } from "./search/types";
import type { HeatRpcMap } from "./heat/types";

/** `library:*` (smart tagging + series, WS-E Phase 2d) is declared in `./library/types.ts`,
 *  files, watched folders and backups in `./library/files.ts`, `stats:*` in `./stats/types.ts`, `book:cast:*` (read-aloud voices) in `./speech/types.ts`,
 *  `ai:voices:*` (premium voices) in `./tts/voices.ts`,
 *  `library:text:*` (search inside books) in `./search/types.ts`,
 *  `book:heat:*` (how much each chapter matters) in `./heat/types.ts`. */
export interface RpcMap extends LibraryRpcMap, LibraryFilesRpcMap, StatsRpcMap, SpeechRpcMap, PaidVoiceRpcMap, SearchRpcMap, HeatRpcMap {
  // ── WS-A: AI core ─────────────────────────────────────────────────────────
  /** Queue a job. Dedupes onto an identical in-flight job (raising its priority if needed). */
  "ai:submit": (spec: JobSpec) => JobTicket;
  /** Resolves when the job finishes (done / error / cancelled). Never rejects for AI errors. */
  "ai:result": (jobId: string) => JobResult;
  /** Returns the number of jobs cancelled. */
  "ai:cancel": (sel: CancelSelector) => number;
  "ai:settings:get": () => PublicAISettings;
  "ai:settings:update": (patch: Partial<AISettings>) => PublicAISettings;
  /** Write-only; stored with safeStorage. An empty string removes the key. */
  "ai:key:set": (key: string) => { ok: boolean };
  /** Tests the stored key with the configured `fast` model. */
  "ai:key:test": () => { ok: boolean; error?: string };
  /** The reader's own Gemini API key, for Google's voices. Write-only, like `ai:key:set`. */
  "ai:google-key:set": (key: string) => { ok: boolean };
  "ai:google-key:test": () => { ok: boolean; error?: string };
  /** Additive (Phase 2a): current health (no key / key rejected / rate limited / offline / ok).
   *  Changes are pushed as `health` events on `ai:event`. */
  "ai:health": () => AIHealthStatus;
  "ai:models": () => ModelInfo[];
  "ai:usage": (sel: { filePath?: string; sinceMs?: number }) => UsageSummary;
  "ai:cache:stats": () => CacheStats;
  /** Returns the number of rows removed. */
  "ai:cache:clear": (sel: CacheSelector) => number;

  // ── WS-D: chapter artifacts, orchestrator, bulk, style ────────────────────
  "chapters:prefs:get": (filePath: string) => BookAIPrefs;
  "chapters:prefs:set": (filePath: string, patch: Partial<BookAIPrefs>) => BookAIPrefs;
  /** Queue whatever is missing/stale for one chapter; returns the status right after queueing. */
  "chapters:ensure": (req: EnsureRequest) => ChapterStatus;
  "chapters:artifacts": (filePath: string, chapterIndex: number) => ChapterArtifacts;
  "chapters:status": (filePath: string) => BookAIStatus;
  /** Additive (Phase 2c): AI chapter titles that are ready, by 0-based index (TOC, labels). */
  "chapters:titles": (filePath: string) => Record<number, string>;
  /** Per chapter and per kind. Never touches user data (user comments live in `annotations`). */
  "chapters:clear": (filePath: string, kind: ArtifactKind | "all", chapterIndex?: number) => void;
  "bulk:start": (req: BulkRequest) => { runId: string };
  "bulk:cancel": (runId: string) => void;
  /** The book's current or most recent run, or null. */
  "bulk:status": (filePath: string) => BulkStatus | null;
  "style:get": (filePath: string) => StyleDictionary;
  "style:regenerate": (filePath: string, component: string, instruction?: string) => JobTicket;

  // ── WS-C: book content, anchors, lexicon ──────────────────────────────────
  /** Parsed + sanitized + id-assigned content; the format is resolved in main. */
  "book:content": (filePath: string) => BookContentV2;
  /** The chapters without their text, for lists outside the reader. */
  "book:outline": (filePath: string) => BookOutline;
  /** One chapter with its text. */
  "book:chapter": (filePath: string, chapterIndex: number) => SourceChapter;
  /** Comics: pages, sections and the series' saved view. Rejects with a readable message. */
  "book:comic": (filePath: string) => ComicOpenResult;
  /** Page sizes once a RAR is unpacked (see `ComicManifest.sizesPending`). */
  "book:comic:sizes": (filePath: string) => ComicPageSize[];
  /** Saves the view for every volume of the comic's series. */
  "book:comic:view": (filePath: string, view: ComicView) => void;
  /** Focus (or open) the book's reader window and navigate to `ref`. */
  "book:reveal": (filePath: string, ref: ParaRef) => void;
  /** Additive: literal search of the whole book. A newer call from the same window cancels the last. */
  "book:find": (filePath: string, req: FindRequest) => FindResult;
  "book:readMarks:get": (filePath: string) => Record<ChapterId, ParaId>;
  "book:readMarks:set": (filePath: string, chapterId: ChapterId, paraId: ParaId) => void;
  /** Additive (Phase 2c): user comments/highlights anchored by ParaRef (`annotations`). The first
   *  call for a book also runs its one-time legacy migration (index anchors → ParaRef). */
  "book:annotations:list": (filePath: string) => BookAnnotation[];
  "book:annotations:add": (a: NewBookAnnotation) => BookAnnotation;
  "book:annotations:delete": (id: number) => void;
  /** Additive: recolour a highlight or edit its note (or a comment's text). Returns the new rows. */
  "book:annotations:update": (ids: number[], patch: AnnotationPatch) => BookAnnotation[];
  /** Additive: every highlight, note, quote and bookmark in reading order; one book or all. */
  "book:notes:list": (filePath?: string) => NoteItem[];
  /** Additive: write notes to a file the user picks in the save dialog (never a renderer path). */
  "book:notes:export": (req: NotesExportRequest) => SaveResult;
  /** Additive: save a share card (PNG bytes) through the save dialog, or copy it. */
  "book:card:save": (png: Uint8Array, suggestedName: string) => SaveResult;
  "book:card:copy": (png: Uint8Array) => void;
  /** Additive (Phase 2c): ParaRefs of rows kept in legacy tables (quotes, bookmarks). */
  "book:anchors:list": (filePath: string) => BookAnchor[];
  "book:anchors:set": (a: BookAnchor) => void;
  "book:anchors:delete": (kind: AnchorKind, refId: string) => void;
  "lexicon:get": () => Lexicon;
  /** Replaces all entries; broadcasts a `lexicon` event with the new version. */
  "lexicon:set": (entries: LexiconEntry[]) => Lexicon;

  // ── WS-B: knowledge ───────────────────────────────────────────────────────
  /** Report the reading position; returns the (possibly advanced) frontier. */
  "knowledge:position": (filePath: string, pos: ReadingPosition) => Frontier;
  "knowledge:frontier": (filePath: string) => Frontier;
  "knowledge:context": (req: KnowledgeContextRequest) => KnowledgeContext;
  /** `frontier` defaults to the book's current frontier (with the global spoiler mode). */
  "knowledge:entityIndex": (filePath: string, frontier?: Frontier) => EntityIndexItem[];
  "knowledge:entity": (filePath: string, id: string, frontier?: Frontier) => EntitySnapshot | null;
  "knowledge:search": (filePath: string, query: string, opts: { frontier?: Frontier; limit?: number }) => SearchHit[];
  "knowledge:edits:apply": (filePath: string, edits: WikiEdit[]) => ApplyResult;
  /** Additive (Phase 2b): `opts.force` re-runs a done chapter (its old run is undone first);
   *  `opts.bookTitle` is used in the prompt and stored as the wiki's title. */
  "knowledge:ingest": (filePath: string, chapterIndex: number, priority: Priority, opts?: { force?: boolean; bookTitle?: string }) => JobTicket;
  /** Whole book, or one chapter (removes what that chapter's run created). */
  "knowledge:clear": (filePath: string, chapterIndex?: number) => void;
  /** Wiki window bulk read. */
  "knowledge:wiki": (filePath: string, frontier?: Frontier) => WikiSnapshot;
  /** Additive (Phase 1): revert one applied edit by its `ApplyResult.undoIds` entry. */
  "knowledge:edits:undo": (filePath: string, undoId: number) => boolean;
  /** Additive (Phase 1): should the "Previously on…" recap be offered now? Starts a reading
   *  session if the book was idle for 30 min. */
  "knowledge:recapStatus": (filePath: string) => RecapStatus;
  /** Additive (Phase 1): the recap up to `chapterIndex` was shown or dismissed. */
  "knowledge:recapSeen": (filePath: string, chapterIndex: number) => void;
  /** Additive (v2): who, where and what is on the visible page. No AI call. */
  "knowledge:scene": (filePath: string, req: SceneRequest) => SceneSnapshot;
  /** Additive (v2): the chapters that name an entity, with a paragraph to jump to. */
  "knowledge:mentions": (filePath: string, entityId: string, frontier?: Frontier) => EntityMentions;

  // ── WS-E: assistant ───────────────────────────────────────────────────────
  "assistant:threads": (filePath: string) => AssistantThread[];
  "assistant:thread": (threadId: string) => { thread: AssistantThread; messages: AssistantMessage[] };
  "assistant:create": (req: { filePath: string; mode: AssistantMode; seed?: AssistantSeed }) => AssistantThread;
  /** Appends the user message and starts an `assistant.turn` job (group `thread:<id>`). */
  "assistant:send": (req: { threadId: string; text: string; seed?: AssistantSeed }) => JobTicket;
  "assistant:proposal": (messageId: string, decision: "apply" | "reject") => ApplyResult;
  "assistant:delete": (threadId: string) => void;
  // Additive (WS-E Phase 1) ─────────────────────────────────────────────────
  "assistant:rename": (threadId: string, title: string) => AssistantThread;
  /** Cancels the thread's running turn (group `thread:<id>`); returns jobs cancelled. */
  "assistant:stop": (threadId: string) => number;
  /** Simulate ("what if…") branches anchored by ParaRef. */
  "assistant:branches": (filePath: string) => SimBranch[];
  "assistant:branch:create": (req: CreateBranchRequest) => SimBranch;
  /** Waits for an in-flight continuation of this branch to be stored first. */
  "assistant:branch:segments": (branchId: string) => SimSegment[];
  /** Starts `branch.continue` (group `branch:<id>`, streams deltas); main appends the segment on success. */
  "assistant:branch:continue": (req: { branchId: string; text: string }) => JobTicket;
  "assistant:branch:delete": (branchId: string) => void;
  /** Vocabulary deck (SM-2). */
  "vocab:list": (filter?: VocabFilter) => VocabItem[];
  "vocab:add": (item: NewVocabItem) => VocabItem;
  "vocab:review": (id: number, grade: VocabGrade) => VocabItem;
  "vocab:delete": (id: number) => void;
  "vocab:stats": (filePath?: string) => VocabStats;
  // Reading companions (additive): chapter check-in cards, digest sources, series catch-up ────
  /** Scores per chapter, and how many missed questions are due or waiting. */
  "assistant:quiz:overview": (filePath: string) => QuizOverview;
  "assistant:quiz:due": (filePath: string) => QuizCard[];
  /** "Review later": schedules missed questions with SM-2 (first due tomorrow). */
  "assistant:quiz:save": (cards: NewQuizCard[]) => QuizOverview;
  "assistant:quiz:result": (r: QuizResultInput) => QuizOverview;
  "assistant:quiz:review": (cardId: number, correct: boolean) => QuizCard;
  /** How many of the reader's quotes, highlights and comments a digest may use. */
  "assistant:digest:sources": (filePath: string) => DigestSources;
  /** The series this book belongs to and its earlier volumes (no parsing), or null. */
  "assistant:series:find": (filePath: string) => SeriesPosition | null;
  /** What a catch-up would read and how many requests it needs. Parses the earlier volumes. */
  "assistant:series:plan": (filePath: string) => SeriesPlan | null;
}

export type RpcChannel = keyof RpcMap;
export type RpcArgs<K extends RpcChannel> = Parameters<RpcMap[K]>;
export type RpcResult<K extends RpcChannel> = Awaited<ReturnType<RpcMap[K]>>;

/** Main → renderer broadcast channels and their payloads. */
export interface EventMap {
  "ai:event": AIEvent;
  /** Live reading progress, automatic shelf moves, import and backup progress, watched folders. */
  "library:event": LibraryEvent | LibraryFilesEvent;
}

export type EventChannel = keyof EventMap;

// ── Allowlists (enforced by the preload; mirrored there because sandboxed preloads cannot
//    require local modules — `electron/foundation.test.ts` checks the copies stay identical) ──

/** RPC channels the preload forwards. Legacy `wiki:*` etc. are NOT reachable through `rpc`. */
export const RPC_CHANNEL_RE = /^(ai|chapters|bulk|style|book|lexicon|knowledge|assistant|vocab|library|stats):/;

/** Events the preload lets a renderer subscribe to through `on`. */
export const EVENT_CHANNELS: readonly EventChannel[] = ["ai:event", "library:event"];

export function isAllowedChannel(channel: unknown): channel is string {
  return typeof channel === "string" && channel.length <= 128 && RPC_CHANNEL_RE.test(channel);
}

export function isAllowedEvent(event: unknown): event is EventChannel {
  return typeof event === "string" && (EVENT_CHANNELS as readonly string[]).includes(event);
}
