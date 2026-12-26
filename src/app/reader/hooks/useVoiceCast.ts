"use client";

/**
 * useVoiceCast: full-cast read-aloud for the chapter on screen.
 *
 * - Lines are found and attributed from the displayed text (`@shared/speech`). What the page says
 *   outright ("said Mara") works at once and without AI; the `chapter.speakers` task then settles
 *   the rest, starting at the page being read. Its answers are cached in main.
 * - Characters come from the wiki as known at the reader's position, so no name, gender or age is
 *   taken from later chapters.
 * - Each speaker gets a voice once and keeps it for the whole book (`voice_cast`); the reader can
 *   choose another one.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { EntityIndexItem } from "@shared/knowledge/types";
import type { Lexicon, RenderedChapter } from "@shared/pipeline/types";
import type { CastMember, SpeakerProfile, SpeakersOutput, SpeechClip } from "@shared/speech/types";
import { applyLexiconText } from "@shared/pipeline/lexicon";
import { castSpeakers, findMember, pickVoice, planClips, profileFromEntity } from "@shared/speech/cast";
import { chunkCastParas, prepareCastParas, resolveLines, toSpeakersParas } from "@shared/speech/chapter";
import { matchRoster, quotesOf } from "@shared/speech/dialogue";
import { hasRpc } from "@/lib/ai/rpc";
import { knowledge } from "@/lib/knowledge/bridge";
import { speech } from "@/lib/speech/bridge";
import type { EdgeVoice } from "../lib/types";
import type { TTSItem } from "./useTTS";

/** How long auto-advance waits for the first answer before reading with what the page says. */
const FIRST_ANSWER_MS = 8000;

export type CastStatus = "off" | "working" | "ready" | "basic";

export interface HeardMember extends CastMember {
  /** Lines so far in this chapter. */
  lines: number;
  /** Their latest line, for trying out voices. */
  sample: string;
  /** Characters they say in this chapter, up to here. */
  chars: number;
}

interface UseVoiceCastOptions {
  /** The "Full cast" setting. */
  enabled: boolean;
  /** Read aloud is open or playing: only then is the AI asked. */
  listening: boolean;
  filePath: string;
  bookTitle: string;
  chapterIndex: number;
  chapter: RenderedChapter | null;
  /** First paragraph on the page: its lines are attributed first. */
  fromParagraph: number;
  /** Null while loading. */
  entities: readonly EntityIndexItem[] | null;
  lexicon: Lexicon;
  voices: readonly EdgeVoice[];
  narrator: string;
}

const NO_LINES: SpeakersOutput["lines"] = {};
const NO_SPEAKERS: SpeakerProfile[] = [];

export function useVoiceCast({
  enabled, listening, filePath, bookTitle, chapterIndex, chapter, fromParagraph, entities, lexicon, voices, narrator,
}: UseVoiceCastOptions) {
  const paras = useMemo(() => (enabled && chapter ? prepareCastParas(chapter.paras) : []), [enabled, chapter]);
  const textKey = useMemo(() => `${chapterIndex}|${paras.map((p) => p.text).join("\n")}`, [chapterIndex, paras]);
  const roster = useMemo(
    () => (entities ?? []).filter((e) => e.type === "character").map((e) => ({ id: e.id, names: [e.name, ...e.aliases].map((n) => applyLexiconText(n, lexicon, "display")) })),
    [entities, lexicon],
  );

  // ── The book's cast ──
  const [cast, setCast] = useState<{ filePath: string; members: CastMember[] } | null>(null);
  const members = useMemo(() => (cast?.filePath === filePath ? cast.members : []), [cast, filePath]);
  const castLoaded = cast?.filePath === filePath;
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const set = (m: CastMember[]) => { if (live) setCast({ filePath, members: m }); };
    if (hasRpc()) speech.cast(filePath).then(set, () => set([]));
    else set([]);
    return () => { live = false; };
  }, [enabled, filePath]);

  const save = useCallback((changed: CastMember[]) => {
    const keys = new Set(changed.map((m) => m.key));
    const next = new Map(changed.map((m) => [m.key, m]));
    setCast((c) => {
      const cur = c?.filePath === filePath ? c.members : [];
      const kept = new Set(cur.map((m) => m.key));
      return { filePath, members: [...cur.map((m) => (keys.has(m.key) ? next.get(m.key)! : m)), ...changed.filter((m) => !kept.has(m.key))] };
    });
    if (hasRpc()) speech.saveCast(filePath, changed).catch((err) => console.warn("[read aloud] the cast was not saved", err));
  }, [filePath]);

  // ── Who says what (AI) ──
  const [answer, setAnswer] = useState<{ key: string; chapter: string; lines: SpeakersOutput["lines"]; speakers: SpeakerProfile[]; status: CastStatus; first: boolean } | null>(null);
  const ai = answer?.key === textKey ? answer : null;
  // When formatting or a rewrite lands mid-chapter, paragraphs it left alone keep their speakers.
  const chapterKey = `${chapterIndex}|${filePath}`;
  const aiLines = answer?.chapter === chapterKey ? answer.lines : NO_LINES;
  const latest = useRef({ paras, roster, members, fromParagraph, bookTitle });
  useEffect(() => { latest.current = { paras, roster, members, fromParagraph, bookTitle }; });
  const doneRef = useRef<string | null>(null);
  const wikiReady = entities !== null;

  useEffect(() => {
    if (!enabled || !listening || !wikiReady || !castLoaded || latest.current.paras.length === 0 || doneRef.current === textKey) return;
    const { paras: all, roster: names, members: cur, fromParagraph: from, bookTitle: book } = latest.current;
    const chunks = chunkCastParas(all);
    // The page being read first, then the rest of the chapter, then what came before.
    const at = Math.max(0, chunks.findIndex((c) => c[c.length - 1].index >= from));
    const order = [...chunks.slice(at), ...chunks.slice(0, at)];
    const group = `speakers:${filePath}`;
    let live = true;
    const patch = (p: Partial<{ status: CastStatus; first: boolean }>, out?: SpeakersOutput) => {
      if (!live) return;
      setAnswer((a) => {
        const old = a?.chapter === chapterKey ? a : null;
        const base = a?.key === textKey ? a : { key: textKey, chapter: chapterKey, lines: old?.lines ?? NO_LINES, speakers: old?.speakers ?? NO_SPEAKERS, status: "working" as const, first: !!old?.first };
        return { ...base, ...p, ...(out && { lines: { ...base.lines, ...out.lines }, speakers: [...base.speakers, ...out.speakers] }) };
      });
    };
    patch({ status: "working" });
    const timer = setTimeout(() => patch({ first: true }), FIRST_ANSWER_MS);
    void (async () => {
      if (!hasRpc()) return patch({ status: "basic", first: true });
      const known = cur.map((m) => m.name);
      let before: { speaker: string; line: string }[] = [];
      for (const chunk of order) {
        const input = { book, paras: toSpeakersParas(chunk), roster: names.map((r) => r.names.slice(0, 5)), known: known.slice(-40), before };
        const res = await speech.speakers(filePath, chapterIndex, input, group).catch(() => null);
        if (!live) return;
        if (res?.state !== "done" || !res.output) return patch({ status: "basic", first: true });
        const out = res.output;
        patch({ first: true }, out);
        for (const s of out.speakers) if (!known.includes(s.name)) known.push(s.name);
        before = input.paras
          .flatMap((p) => p.quotes.map(([a, b], i) => ({ speaker: out.lines[p.id]?.[i] || "?", line: p.text.slice(a, b).slice(0, 160) })))
          .slice(-4);
      }
      doneRef.current = textKey;
      patch({ status: "ready", first: true });
    })();
    return () => {
      live = false;
      clearTimeout(timer);
      if (hasRpc()) void speech.cancelGroup(group).catch(() => {});
    };
  }, [enabled, listening, wikiReady, castLoaded, textKey, chapterKey, filePath, chapterIndex]);

  const lines = useMemo(() => resolveLines(paras, aiLines, roster), [paras, aiLines, roster]);

  // ── Speakers of this chapter → voices ──
  const status: CastStatus = !enabled ? "off" : ai?.status ?? "working";
  const speakerNames = useMemo(() => [...new Set([...lines.values()].flat().filter((n): n is string => !!n))], [lines]);
  const [wikiProfiles, setWikiProfiles] = useState<Record<string, Pick<SpeakerProfile, "gender" | "age">>>({});
  const profilesRef = useRef(wikiProfiles);
  useEffect(() => { profilesRef.current = wikiProfiles; });
  // `roster` is new whenever the wiki or the reading position moves on: characters whose gender or
  // age was still unknown are looked up again then.
  useEffect(() => {
    if (!hasRpc()) return;
    let live = true;
    const open = (id: string) => {
      const p = profilesRef.current[id];
      return !p || p.gender === "unknown" || p.age === "unknown";
    };
    const ids = [...new Set(speakerNames.map((n) => matchRoster(n, roster)?.id).filter((id): id is string => !!id && open(id)))];
    if (ids.length === 0) return;
    void Promise.all(ids.map(async (id) => {
      const e = await knowledge.entity(filePath, id).catch(() => null);
      return [id, profileFromEntity(e ?? { shortDescription: "", details: [] })] as const;
    })).then((rows) => { if (live) setWikiProfiles((cur) => ({ ...cur, ...Object.fromEntries(rows) })); });
    return () => { live = false; };
  }, [speakerNames, roster, filePath]);

  useEffect(() => {
    if (!castLoaded || voices.length === 0) return;
    const speakers = speakerNames.flatMap((name): SpeakerProfile[] => {
      const said = ai?.speakers.find((s) => s.name === name);
      const id = matchRoster(name, roster)?.id;
      const wiki = id ? wikiProfiles[id] : undefined;
      if (id && !wiki && hasRpc()) return []; // its gender is on the way
      if (!said && !wiki && status === "working") return []; // the AI will say who this is
      const pick = <K extends "gender" | "age">(k: K) => (wiki && wiki[k] !== "unknown" ? wiki[k] : said?.[k] ?? "unknown") as SpeakerProfile[K];
      return [{ name, gender: pick("gender"), age: pick("age") }];
    });
    const changed = castSpeakers(speakers, members, { roster, voices, narrator });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- casting is saved to the database here; the state mirrors it
    if (changed.length) save(changed);
  }, [castLoaded, voices, speakerNames, ai, roster, wikiProfiles, status, members, narrator, save]);

  // ── Playback ──
  const byId = useMemo(() => new Map(paras.map((p) => [p.id, p])), [paras]);
  const plan = useCallback((item: TTSItem): SpeechClip[] | null => {
    const p = byId.get(item.id);
    if (!p?.speechSpans || p.speech !== item.text) return null;
    return planClips(item.text, p.speechSpans, lines.get(p.id) ?? [], narrator, (name) => findMember(name, members, roster));
  }, [byId, lines, narrator, members, roster]);

  /** Speakers up to a paragraph, busiest first: listing later ones would give away who turns up. */
  const heardUpTo = useCallback((index: number): HeardMember[] => {
    const heard = new Map<string, { lines: number; sample: string; chars: number }>();
    for (const p of paras) {
      if (p.index > index) break;
      const quotes = quotesOf(p.spans);
      (lines.get(p.id) ?? []).forEach((name, i) => {
        const m = name ? findMember(name, members, roster) : null;
        const before = m && heard.get(m.key);
        const said = p.text.slice(quotes[i].start, quotes[i].end);
        if (m) heard.set(m.key, { lines: (before?.lines ?? 0) + 1, sample: said, chars: (before?.chars ?? 0) + said.length });
      });
    }
    return members.flatMap((m) => (heard.has(m.key) ? [{ ...m, ...heard.get(m.key)! }] : [])).sort((a, b) => b.lines - a.lines);
  }, [paras, lines, members, roster]);

  const setVoice = useCallback((key: string, voice: string) => {
    const m = members.find((x) => x.key === key);
    if (m) save([{ ...m, voice, pitch: 0, pinned: true }]);
  }, [members, save]);

  const resetVoice = useCallback((key: string) => {
    const m = members.find((x) => x.key === key);
    if (m) save([{ ...m, ...pickVoice(m, voices, narrator, members.filter((x) => x.key !== key)), pinned: false }]);
  }, [members, voices, narrator, save]);

  return {
    status,
    /** Auto-advance may start: the first answer is in, or it is taking too long. */
    settled: !enabled || paras.length === 0 || !!ai?.first,
    members,
    plan: enabled ? plan : null,
    heardUpTo,
    setVoice,
    resetVoice,
  };
}

export type VoiceCast = ReturnType<typeof useVoiceCast>;
