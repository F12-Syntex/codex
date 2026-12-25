// Reader UI types. Book content types live in @shared/pipeline/types (BookContentV2, TocEntry).

import type { ParaIndent, TextAlign } from "@shared/reader-comfort";

export interface ReaderBookmark {
  id: number;
  filePath: string;
  chapterIndex: number;
  paragraphIndex: number;
  label: string;
  createdAt: string;
}

export interface WordBoundary {
  type: "WordBoundary";
  offset: number;
  duration: number;
  text: string;
}

export type ReadingTheme = "dark" | "light" | "sepia" | "sage" | "dusk";
/** "pages": turn a page at a time. "scroll": the chapter is one scrolling column. */
export type PageFlow = "pages" | "scroll";
export type TTSHighlightMode = "word" | "paragraph" | "both" | "none";
export type TTSProvider = "edge";

export interface ReaderSettings {
  readingTheme: ReadingTheme;
  /** Paper follows the library's Light/Dark appearance; picking a paper turns it off. */
  paperFollowsApp: boolean;
  ttsProvider: TTSProvider;
  ttsVoice: string;
  ttsRate: number;
  ttsPitch: number;
  ttsVolume: number;
  ttsAutoAdvance: boolean;
  ttsHighlightMode: TTSHighlightMode;
  ttsShowReadMark: boolean;
  /** Read each character's lines in their own voice. */
  ttsFullCast: boolean;
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  paraSpacing: number;
  textPadding: number;
  maxTextWidth: number;
  pageFlow: PageFlow;
  /** The paragraph being read in full ink, the ones around it a step back. */
  lyrics: boolean;
  /** The contents column beside the text. */
  sleeve: boolean;
  /** What stays open around the text while listening. All off: only the text and the player. */
  listenSleeve: boolean;
  listenVoices: boolean;
  listenTrack: boolean;
  animatedPageTurn: boolean;
  immersiveMode: boolean;
  /** em added between letters / words. */
  letterSpacing: number;
  wordSpacing: number;
  textAlign: TextAlign;
  hyphenate: boolean;
  paraIndent: ParaIndent;
  /** Show system messages, stat screens, quests and items of game novels as cards. */
  gameElements: boolean;
  /** Reading ruler: on/off, lines kept clear, how far the rest steps back (percent). */
  rulerOn: boolean;
  rulerLines: number;
  rulerDim: number;
  /** Auto page turn speed (words a minute). Whether it runs is never saved. */
  autoTurnWpm: number;
  /** Cards beside the page about who and what is on it. */
  sceneCompanion: boolean;
  /** The help column was left open, so it opens with the book. */
  scenePinned: boolean;
  /** Tint the page edges to match the mood of the text. */
  sceneAmbience: boolean;
}

export interface CustomFont {
  name: string;
  family: string;
  file: string;
}

export interface EdgeVoice {
  name: string;
  shortName: string;
  gender: string;
  locale: string;
}

export type TTSStatus = "idle" | "synthesizing" | "playing" | "paused";

export interface TTSState {
  status: TTSStatus;
  currentParagraph: number;
}

/** Class names per paper, for surfaces that aren't on the tokens (the comic reader). */
export interface ThemeClasses {
  bg: string;
  bgRaw: string;
  text: string;
  muted: string;
  surface: string;
  panel: string;
  border: string;
  btn: string;
  btnActive: string;
  subtle: string;
  input: string;
}
