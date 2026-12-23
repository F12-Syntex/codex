/**
 * Page-level reads: who, where and what is on the visible page (`knowledge:scene`), and where an
 * entity is named (`knowledge:mentions`).
 *
 * Both work from the book's text plus the wiki, never from a model call, so they are right for
 * chapters that were never analysed and after any edit or merge. The text scan of a chapter is
 * kept in memory, so a page turn only filters it.
 *
 * Spoiler rule: the reader may be in the middle of a chapter whose analysis already covers its
 * ending. What was known at the frontier is shown in full. Anything first learned in this chapter
 * is shown only as far as the text up to the last visible paragraph supports it: an entity once
 * it has been named, a fact once its paragraph has been read, a scene's summary once it is over.
 */

import type { SqlDb } from "../db/sql";
import { hashOf } from "../shared/ai/hash";
import type {
  EntityDetail, EntityMentions, Frontier, SceneEntity, SceneInfo, SceneRequest, SceneSnapshot,
} from "../shared/knowledge/types";
import type { ParaId } from "../shared/pipeline/types";
import { maxChapterSql } from "./frontier";
import { NameMatcher, ownerAt, type KnownName, type NameHit } from "./mentions";
import { arcItems, arcsAt, bookNames, mcAt, mcStatsBrief, snapshotsFor } from "./read";
import type { BookSource } from "./search";
import { validateType, type WikiEntryRow } from "./store";

type Chapter = Awaited<ReturnType<BookSource["getBook"]>>["chapters"][number];

const MAX_SCANS = 24;
const MAX_FACTS = 3;
const MAX_ARCS = 4;
/** Paragraph reads between yields to the event loop in a whole-book scan. */
const YIELD_CHAPTERS = 40;

interface Seen {
  count: number;
  /** Ordinal of the last paragraph naming it. */
  last: number;
  onPage: boolean;
  /** Name to show: the display name once it has been used, else the alias that was. */
  name: string;
}

const textOf = (p: { kind: string; text: string }) => (p.kind === "image" ? "" : p.text ?? "");

export class SceneReader {
  private readonly scans = new Map<string, NameHit[][]>();

  constructor(private readonly db: SqlDb, private readonly books?: BookSource) {}

  private async chapters(filePath: string): Promise<Chapter[]> {
    return this.books ? (await this.books.getBook(filePath)).chapters : [];
  }

  private scan(filePath: string, chapter: Chapter, names: KnownName[]): NameHit[][] {
    const key = hashOf(filePath, chapter.index, chapter.sourceHash, names.map((n) => [n.entryId, n.name, n.since, n.relevance, n.primary]));
    let hits = this.scans.get(key);
    if (hits) this.scans.delete(key);
    else hits = new NameMatcher(names).scan(chapter.paras.map(textOf));
    this.scans.set(key, hits); // most recently used last
    if (this.scans.size > MAX_SCANS) this.scans.delete(this.scans.keys().next().value as string);
    return hits;
  }

  async scene(filePath: string, req: SceneRequest, f: Frontier): Promise<SceneSnapshot> {
    const { db } = this;
    const ch = req.chapterIndex;
    const out: SceneSnapshot = {
      filePath, chapterIndex: ch, frontier: f, present: [], relationships: [], arcs: [],
      hasKnowledge: !!db.get("SELECT 1 FROM knowledge_runs WHERE file_path = ? AND chapter_index = ? AND status = 'done'", [filePath, ch])
        || !!db.get("SELECT 1 FROM wiki_chapter_summaries WHERE file_path = ? AND chapter_index = ?", [filePath, ch]),
    };
    const chapter = (await this.chapters(filePath)).find((c) => c.index === ch);
    if (!chapter || chapter.paras.length === 0) return out;

    const ordOf = (id: ParaId | undefined) => (id ? chapter.paras.findIndex((p) => p.id === id) : -1);
    const start = Math.max(0, ordOf(req.paraId));
    const end = Math.max(start, ordOf(req.endParaId));
    const known = maxChapterSql(f);
    const finished = ch <= known;

    const info = this.sceneAt(filePath, ch, Math.floor((start + end) / 2), finished);
    if (info) out.scene = info;

    // ── Who is named up to here ──
    const seen = new Map<string, Seen>();
    this.scan(filePath, chapter, bookNames(db, filePath)).slice(0, end + 1).forEach((hits, ord) => {
      for (const h of hits) {
        // A name learned in this very chapter counts only for an entity that is new in it: on an
        // older one it would give away that the two are the same.
        const owner = ownerAt(h.owners, known) ?? this.newcomer(filePath, ownerAt(h.owners, ch), known);
        if (!owner) continue;
        const s = seen.get(owner.entryId) ?? { count: 0, last: ord, onPage: false, name: owner.name };
        s.count += h.count;
        s.last = ord;
        s.onPage ||= ord >= start;
        if (owner.primary) s.name = owner.name;
        seen.set(owner.entryId, s);
      }
    });
    if (seen.size > 0) this.fill(out, chapter, seen, end);
    out.arcs = this.arcsWith(filePath, out.present, f);
    const mc = mcStatsBrief(mcAt(db, filePath, f));
    if (mc) out.mc = mc;
    return out;
  }

  private newcomer(filePath: string, owner: KnownName | null, known: number): KnownName | null {
    if (!owner) return null;
    const e = this.db.get<{ first_appearance: number }>("SELECT first_appearance FROM wiki_entries WHERE file_path = ? AND id = ?", [filePath, owner.entryId]);
    return e && e.first_appearance > known ? owner : null;
  }

  private fill(out: SceneSnapshot, chapter: Chapter, seen: Map<string, Seen>, end: number): void {
    const { db } = this;
    const { filePath, frontier: f, chapterIndex: ch } = out;
    const known = maxChapterSql(f);
    const marks = [...seen].map(() => "?").join(",");
    const ids = [...seen.keys()];
    const rows = db.all<WikiEntryRow>(`SELECT * FROM wiki_entries WHERE file_path = ? AND id IN (${marks})`, [filePath, ...ids]);
    const snaps = new Map(snapshotsFor(db, filePath, rows.filter((r) => r.first_appearance <= known), f).map((s) => [s.id, s]));

    const previous = new Map<string, number>();
    for (const r of db.all<{ entry_id: string; last: number }>(
      `SELECT entry_id, MAX(chapter_index) AS last FROM wiki_appearances WHERE file_path = ? AND chapter_index < ? AND entry_id IN (${marks}) GROUP BY entry_id`,
      [filePath, ch, ...ids],
    )) previous.set(r.entry_id, Number(r.last));

    // Facts from this chapter that the text so far already supports.
    const read = new Map<string, EntityDetail[]>();
    if (ch > known) {
      for (const d of db.all<{ entry_id: string; category: string; content: string; source_text: string; relevance: number; para_id: string }>(
        `SELECT entry_id, category, content, source_text, relevance, para_id FROM wiki_details
         WHERE file_path = ? AND chapter_index = ? AND para_ord <= ? AND COALESCE(revealed_chapter, 0) <= ? AND entry_id IN (${marks})`,
        [filePath, ch, end, ch, ...ids],
      )) {
        const item: EntityDetail = { chapter: ch, category: d.category, content: d.content, superseded: false, relevance: d.relevance, paraId: d.para_id };
        if (d.source_text) item.source = d.source_text;
        const list = read.get(d.entry_id);
        if (list) list.push(item);
        else read.set(d.entry_id, [item]);
      }
    }

    out.present = rows
      .map((e): SceneEntity => {
        const s = seen.get(e.id)!;
        const snap = snaps.get(e.id);
        const facts = [...(snap?.details.filter((d) => !d.superseded) ?? []), ...(read.get(e.id) ?? [])]
          .sort((a, b) => (b.relevance ?? 3) - (a.relevance ?? 3) || b.chapter - a.chapter)
          .slice(0, MAX_FACTS);
        return {
          id: e.id,
          name: snap?.name ?? s.name,
          type: validateType(e.type),
          color: e.color || "blue",
          shortDescription: snap?.shortDescription ?? "",
          status: snap?.status ?? "active",
          significance: snap?.significance ?? 1,
          aliases: snap?.aliases ?? [],
          onPage: s.onPage,
          mentions: s.count,
          lastParaId: chapter.paras[s.last].id,
          isNew: !snap,
          previousChapter: snap ? previous.get(e.id) ?? null : null,
          facts,
        };
      })
      .sort((a, b) =>
        Number(b.onPage) - Number(a.onPage) || b.significance - a.significance || b.mentions - a.mentions || a.name.localeCompare(b.name));

    const pairs = new Set<string>();
    for (const e of out.present) {
      for (const r of snaps.get(e.id)?.relationships ?? []) {
        // Symmetric relations are listed on both ends; keep one.
        if (!seen.has(r.targetId) || pairs.has(`${r.targetId}|${e.id}|${r.relation}`)) continue;
        pairs.add(`${e.id}|${r.targetId}|${r.relation}`);
        out.relationships.push({ sourceId: e.id, targetId: r.targetId, relation: r.relation, since: r.since });
      }
    }
  }

  private arcsWith(filePath: string, present: SceneEntity[], f: Frontier): SceneSnapshot["arcs"] {
    const ids = present.filter((e) => !e.isNew).map((e) => e.id);
    if (ids.length === 0) return [];
    const involved = new Set(
      this.db
        .all<{ arc_id: string }>(`SELECT DISTINCT arc_id FROM wiki_arc_entities WHERE file_path = ? AND entry_id IN (${ids.map(() => "?").join(",")})`, [filePath, ...ids])
        .map((r) => r.arc_id),
    );
    if (involved.size === 0) return [];
    const open = arcsAt(this.db, filePath, f).filter((a) => involved.has(a.id) && a.status !== "resolved" && a.status !== "abandoned");
    const latest = (a: (typeof open)[number]) => a.beats[a.beats.length - 1]?.chapter ?? a.startChapter;
    return arcItems(open.sort((a, b) => latest(b) - latest(a)).slice(0, MAX_ARCS));
  }

  private sceneAt(filePath: string, ch: number, ord: number, finished: boolean): SceneInfo | null {
    const rows = this.db.all<{
      seq: number; title: string; summary: string; location: string | null; location_id: string | null;
      time_label: string | null; mood: string | null; start_para: string; start_ord: number;
    }>("SELECT * FROM wiki_scenes WHERE file_path = ? AND chapter_index = ? ORDER BY seq", [filePath, ch]);
    const s = rows.filter((r) => r.start_ord <= ord).pop();
    if (!s) return null;
    const info: SceneInfo = { index: Number(s.seq), title: s.title, startParaId: s.start_para };
    if (s.location) info.location = s.location;
    if (s.location_id && this.db.get("SELECT 1 FROM wiki_entries WHERE file_path = ? AND id = ?", [filePath, s.location_id])) info.locationId = s.location_id;
    if (s.time_label) info.time = s.time_label;
    if (s.mood) info.mood = s.mood;
    if (finished && s.summary) info.summary = s.summary;
    return info;
  }

  async mentions(filePath: string, entityId: string, f: Frontier): Promise<EntityMentions> {
    const out: EntityMentions = { total: 0, chapters: [] };
    const known = maxChapterSql(f);
    const names = bookNames(this.db, filePath).filter((n) => n.since <= known);
    const own = names.filter((n) => n.entryId === entityId);
    if (own.length === 0) return out;
    // Only paragraphs that contain one of its words are worth matching properly.
    const needles = [...new Set(own.map((n) => n.name.replace(/^the\s+/i, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean)[0]?.toLowerCase()).filter((w): w is string => !!w))];
    const matcher = new NameMatcher(names);
    let sinceYield = 0;
    for (const chapter of await this.chapters(filePath)) {
      const partial = chapter.index === known + 1 && f.paraId ? chapter.paras.findIndex((p) => p.id === f.paraId) : -1;
      if (chapter.index > known && partial < 0) continue;
      const paras = partial >= 0 ? chapter.paras.slice(0, partial + 1) : chapter.paras;
      const texts = paras.map(textOf);
      if (texts.some((t) => needles.some((n) => t.toLowerCase().includes(n)))) {
        let count = 0;
        let first = -1;
        matcher.scan(texts).forEach((hits, ord) => {
          for (const h of hits) {
            if (ownerAt(h.owners, known)?.entryId !== entityId) continue;
            count += h.count;
            if (first < 0) first = ord;
          }
        });
        if (count > 0) {
          out.total += count;
          out.chapters.push({ chapter: chapter.index, count, firstParaId: paras[first].id });
        }
      }
      if (++sinceYield % YIELD_CHAPTERS === 0) await new Promise<void>((r) => setImmediate(r));
    }
    return out;
  }
}
