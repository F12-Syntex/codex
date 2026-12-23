/**
 * Knowledge v2: migration of existing wikis, text-checked ingestion, history at every frontier,
 * and the page-level reads (sql.js).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { openSqlJsDb } from "./db/sqljs";
import type { SqlDb } from "./db/sql";
import { runMigrations } from "./db/migrate";
import { knowledgeMigrations } from "./knowledge/schema";
import { clearChapterKnowledge, ingestChapter, KNOWLEDGE_TASK_VERSION, KnowledgeLane } from "./knowledge/ingest";
import { NameMatcher, ownerAt, QuoteLocator, type KnownName } from "./knowledge/mentions";
import { createKnowledgeService } from "./knowledge/service";
import { fakeBooks, makeSourceChapter } from "./ai/testing";
import * as store from "./knowledge/store";
import type { Frontier } from "./shared/knowledge/types";

const FP = "/books/scene.epub";
const silent = () => {};
const at = (chapterIndex: number, paraId?: string): Frontier => ({ chapterIndex, mode: "frontier", ...(paraId ? { paraId } : {}) });
const OFF: Frontier = { chapterIndex: -1, mode: "off" };

async function openDb(upTo = Infinity): Promise<SqlDb> {
  const db = await openSqlJsDb();
  assert.deepEqual(runMigrations(db, [{ area: "knowledge", migrations: knowledgeMigrations.filter((m) => m.version <= upTo) }], silent).errors, []);
  return db;
}

const chapters = [
  makeSourceChapter(0, [
    "Mara Venn climbed the wall of Duskport.",
    "Will you come down? Joss asked. He carried her father's sword.",
    "Joss laughed.",
  ]),
  makeSourceChapter(1, [
    "The next morning Mara walked to the harbour.",
    "Nobody was there but gulls.",
    "Below deck, a man waited in the dark.",
    "“Call me Teodor,” he said, and broke the sword over his knee.",
    "So Teodor was the Grey Fox. Joss had lied to Mara.",
  ]),
  makeSourceChapter(2, ["Mara sailed at noon. Joss was gone, and nobody spoke of Joss again."]),
];
const books = fakeBooks({ [FP]: chapters });

const replies: Record<number, unknown> = {
  0: {
    chapter_summary: { summary: "Mara meets Joss.", mood: "calm", key_events: ["Mara climbs the wall, alone", "Joss arrives"] },
    scenes: [{ starts_with: "Mara Venn climbed the wall", title: "On the wall", location: "Duskport", mood: "Calm", summary: "They talk." }],
    new_entries: [
      { id: "mara-venn", name: "Mara Venn", type: "character", shortDescription: "A climber.", description: "Climbs the wall.", significance: 4, aliases: [{ alias: "Mara", relevance: 5 }],
        relationships: [{ targetId: "joss", relation: "Ally", since: 0 }] },
      { id: "joss", name: "Joss", type: "character", shortDescription: "Mara's friend.", description: "Laughs easily.", significance: 2,
        details: [
          { content: "Carries her father's sword", category: "possession", source: "He carried her father’s sword", relevance: 4 },
          { content: "Owns a rope", category: "possession", source: "He bought a rope", relevance: 2 },
        ] },
      { id: "duskport", name: "Duskport", type: "location", shortDescription: "A walled port.", description: "" },
      { id: "will", name: "Will", type: "character", shortDescription: "A guard.", description: "" },
    ],
    new_arcs: [{ id: "sword", name: "The Sword", arc_type: "plot", description: "", entities: [{ entry_id: "joss", role: "x" }], initial_beat: { beat_type: "setup", description: "A sword" } }],
    mc_stats: [{ key: "gold", category: "currency", name: "Gold", value: "5", is_active: true }],
  },
  1: {
    chapter_summary: { summary: "Teodor breaks the sword.", mood: "tension", key_events: [] },
    scenes: [
      { starts_with: "The next morning Mara walked to the", title: "The empty harbour", time: "the next morning", summary: "Nobody." },
      { starts_with: "Below deck a man waited", title: "Below deck", mood: "dread", summary: "Teodor breaks the sword." },
      { starts_with: "Words that are not in the book", title: "Invented" },
    ],
    new_entries: [{
      id: "teodor", name: "Teodor", type: "character", shortDescription: "Secretly the Grey Fox.", description: "The Grey Fox.", significance: 3,
      aliases: [{ alias: "Grey Fox", relevance: 4 }],
      details: [
        { content: "Broke the sword", category: "history", source: "broke the sword over his knee", relevance: 3 },
        { content: "Is the Grey Fox", category: "secret", source: "Teodor was the Grey Fox", relevance: 5 },
      ],
    }],
    updates: [
      { id: "joss", shortDescription: "The friend who lied to Mara.", descriptionAppend: "Lied to Mara.", endedRelationships: [{ targetId: "mara-venn", relation: "ally" }],
        relationships: [{ targetId: "mara-venn", relation: "enemy", since: 1 }],
        details: [{ content: "carries her father's sword.", category: "possession" }],
        supersede: [{ category: "possession", fact: "Carries her father's sword" }] },
    ],
    arc_updates: [{ arc_id: "sword", status: "climax", beat: { beat_type: "climax", description: "Broken" } }],
    mc_stats: [{ key: "gold", category: "currency", name: "Gold", value: "9", is_active: true }],
  },
  2: { chapter_summary: { summary: "Mara sails.", mood: "calm", key_events: [] }, new_entries: [], updates: [] },
};

async function build(db: SqlDb, order = [0, 1, 2]) {
  const lane = new KnowledgeLane();
  const prompts: string[] = [];
  const ingest = (i: number, force = false) =>
    ingestChapter(
      {
        db, lane, getChapter: (fp, n) => books.getChapter(fp, n),
        complete: async ({ user }) => {
          prompts.push(user);
          return JSON.stringify({ mc_entity_id: i === 2 ? "made-up-hero" : "mara-venn", batch: [{ chapter_index: i, new_entries: [], updates: [], ...(replies[i] as object) }] });
        },
      },
      { filePath: FP, chapterIndex: i, force, signal: new AbortController().signal },
    );
  for (const i of order) await ingest(i);
  return { ingest, prompts, svc: createKnowledgeService({ db, books, spoilerMode: () => "frontier" }) };
}

const dump = (db: SqlDb) =>
  JSON.stringify([...store.WIKI_TABLES, ...store.KNOWLEDGE_TABLES].map((t) => [
    t, db.all(`SELECT * FROM ${t}`).map((r) => JSON.stringify({ ...r, id: 0, updated_at: 0, processed_at: 0, created_ids: 0 })).sort(),
  ]));

// ── Matching ────────────────────────────────────────────────────────────────

const name = (entryId: string, n: string, since = 0, primary = true, relevance = 5): KnownName => ({ entryId, name: n, since, primary, relevance });
const ids = (m: NameMatcher, text: string, ch = 0) =>
  m.scan([text])[0].map((h) => `${ownerAt(h.owners, ch)?.entryId ?? "?"}:${h.count}`).sort();

test("matcher: whole words, longest name, capitals, ordinary words, unspaced scripts", () => {
  const m = new NameMatcher([
    name("kim-a", "Kim Soyoung"), name("kim-a", "Kim", 0, false, 4), name("kim-b", "Kim Dokja"), name("will", "Will"),
    name("order", "The Silver Order"), name("jw", "Jin-Woo"), name("strange", "Dr. Strange"), name("li", "李明"), name("magic", "mana"),
  ]);
  assert.deepEqual(ids(m, "Kim Dokja met Kim. Kimberly left."), ["kim-a:1", "kim-b:1"]);
  assert.deepEqual(ids(m, "Will you go? I will. Then Will left; “Will you?”"), ["will:1"]);
  assert.deepEqual(ids(m, "Will's hat."), ["will:1"], "no lowercase use in the chapter: a sentence start is fine");
  assert.deepEqual(ids(m, "A Silver Order knight; a silver order of fries."), ["order:1"]);
  assert.deepEqual(ids(m, "Jin-Woo’s mana. Jin. Woo. Dr. Strange nodded. Mana!"), ["jw:1", "magic:2", "strange:1"]);
  assert.deepEqual(ids(m, "昨天李明来了，李明笑了。"), ["li:2"]);
});

test("matcher: a name used by two entries goes to the one the reader knows, or to nobody", () => {
  const m = new NameMatcher([name("a", "Fox", 0, false, 4), name("b", "Fox", 3, true), name("c", "Rook", 0, false, 4), name("d", "Rook", 0, false, 4)]);
  assert.deepEqual(ids(m, "Then Fox ran.", 0), ["a:1"]);
  assert.deepEqual(ids(m, "Then Fox ran.", 3), ["b:1"]);
  assert.deepEqual(ids(m, "Then Rook ran.", 0), ["?:1"]);
});

test("quotes are located despite punctuation and trailing changes", () => {
  const q = new QuoteLocator(["", "“Stop!” she cried.", "He   didn’t stop. He ran on and on into the wood."]);
  assert.equal(q.find("stop she cried"), 1);
  assert.equal(q.find("He didn't stop. He ran on, laughing madly"), 2);
  assert.equal(q.find("stop", 2), 2);
  assert.equal(q.find("never said"), -1);
  assert.equal(q.find("top she"), -1, "whole words only");
});

// ── Ingestion ───────────────────────────────────────────────────────────────

test("ingest: facts are anchored to paragraphs; invented quotes are never shown", async () => {
  const db = await openDb();
  const { svc, prompts } = await build(db);
  const joss = svc.getEntity(FP, "joss", at(0))!;
  const sword = joss.details.find((d) => /sword/.test(d.content))!;
  assert.equal(sword.paraId, chapters[0].paras[1].id);
  assert.ok(sword.source);
  const rope = joss.details.find((d) => /rope/.test(d.content))!;
  assert.equal(rope.source, undefined);
  assert.equal(rope.paraId, undefined);
  // The next chapter's prompt lists what is known about the people named in it.
  assert.match(prompts[1], /known: \[possession\] Carries her father's sword; \[possession\] Owns a rope/);
  // Named in the text but left out of the model's reply: still an appearance.
  assert.deepEqual(svc.getEntity(FP, "mara-venn", OFF)!.appearances, [0, 1, 2]);
  assert.deepEqual(svc.wiki(FP, OFF).summaries[0].keyEvents, ["Mara climbs the wall, alone", "Joss arrives"]);
  assert.equal(store.getMCEntityId(db, FP), "mara-venn", "an id that does not exist is ignored");
  db.close();
});

test("ingest: only the named fact is superseded, repeats are dropped, relationships end", async () => {
  const db = await openDb();
  const { svc } = await build(db);
  const facts = svc.getEntity(FP, "joss", at(1))!.details;
  assert.deepEqual(facts.map((d) => [d.content, d.superseded]), [["Carries her father's sword", true], ["Owns a rope", false]]);
  assert.deepEqual(svc.getEntity(FP, "joss", at(0))!.relationships.map((r) => r.relation), ["ally"]);
  assert.deepEqual(svc.getEntity(FP, "joss", at(1))!.relationships.map((r) => r.relation), ["enemy"]);
  db.close();
});

test("history: descriptions, stats and arcs read as they stood at the frontier", async () => {
  const db = await openDb();
  const { svc } = await build(db);
  const joss = (f: Frontier) => svc.getEntity(FP, "joss", f)!;
  assert.equal(joss(at(0)).shortDescription, "Mara's friend.");
  assert.equal(joss(at(1)).shortDescription, "The friend who lied to Mara.");
  assert.equal(joss(at(0)).description, "Laughs easily.");
  assert.equal(joss(OFF).description, "Laughs easily.\n\nLied to Mara.");
  assert.deepEqual([0, 1].map((c) => svc.wiki(FP, at(c)).mc!.stats[0].value), ["5", "9"]);
  assert.deepEqual([0, 1].map((c) => svc.wiki(FP, at(c)).arcs[0].status), ["setup", "climax"]);
  db.close();
});

test("history: analysing chapters out of order does not turn the present back", async () => {
  const db = await openDb();
  const { svc, ingest } = await build(db);
  // Chapter 0 again, after chapters 1 and 2.
  await ingest(0, true);
  assert.equal(store.getWikiEntry(db, FP, "joss")!.short_description, "The friend who lied to Mara.");
  assert.equal(store.getMCStats(db, FP)[0].value, "9");
  assert.equal(svc.getEntity(FP, "joss", at(0))!.shortDescription, "Mara's friend.");
  db.close();
});

test("undo: clearing or re-running a chapter leaves no trace of the old run", async () => {
  const db = await openDb();
  const { ingest } = await build(db, [0]);
  const after0 = dump(db);
  await ingest(1);
  const after1 = dump(db);
  await ingest(1, true);
  assert.equal(dump(db), after1);
  clearChapterKnowledge(db, FP, 1);
  assert.equal(dump(db), after0);
  store.clearWiki(db, FP);
  for (const t of store.KNOWLEDGE_TABLES) assert.equal(db.all(`SELECT * FROM ${t}`).length, 0, t);
  db.close();
});

test("merge: aliases keep their strength and chapter, notes follow, and undo restores both", async () => {
  const db = await openDb();
  const { svc } = await build(db);
  const before = dump(db);
  const r = svc.applyEdits(FP, [{ op: "merge", sourceId: "teodor", targetId: "joss" }]);
  assert.equal(r.applied, 1);
  assert.deepEqual(svc.getEntity(FP, "joss", at(0))!.aliases, [], "names from chapter 1 stay hidden at chapter 0");
  assert.deepEqual(svc.getEntity(FP, "joss", at(1))!.aliasDetails, [{ alias: "Grey Fox", type: "name", relevance: 4 }, { alias: "Teodor", type: "name", relevance: 4 }]);
  assert.equal(svc.undoEdit(FP, r.undoIds![0]), true);
  assert.equal(dump(db), before);
  db.close();
});

test("merge: undo brings back a relationship of the target that the merge dropped as a duplicate", async () => {
  const db = await openDb();
  const { svc } = await build(db);
  store.addWikiRelationship(db, FP, { sourceId: "joss", targetId: "mara-venn", relation: "owes", sinceChapter: 5 });
  store.addWikiRelationship(db, FP, { sourceId: "teodor", targetId: "mara-venn", relation: "owes", sinceChapter: 1 });
  const before = dump(db);
  const r = svc.applyEdits(FP, [{ op: "merge", sourceId: "teodor", targetId: "joss" }]);
  assert.deepEqual(db.all("SELECT source_id, since_chapter FROM wiki_relationships WHERE relation = 'owes'"), [{ source_id: "joss", since_chapter: 1 }]);
  assert.equal(svc.undoEdit(FP, r.undoIds![0]), true);
  assert.equal(dump(db), before);
  db.close();
});

test("history: analysing an earlier chapter keeps a newer stat from before stats had a history", async () => {
  const db = await openDb();
  store.upsertWikiMeta(db, FP, "Old Book");
  store.upsertMCStat(db, FP, { key: "gold", category: "currency", name: "Gold", value: "50", isActive: true, chapter: 10 });
  const { svc } = await build(db, [0]);
  assert.deepEqual([at(0), at(10), OFF].map((f) => svc.wiki(FP, f).mc!.stats[0].value), ["5", "50", "50"]);
  clearChapterKnowledge(db, FP, 0);
  assert.equal(store.getMCStats(db, FP)[0].value, "50");
  db.close();
});

test("merge: a secret identity's description, facts and ties stay hidden until the chapter that reveals it", async () => {
  const db = await openDb();
  const { svc, ingest } = await build(db, [0, 1]);
  db.run("INSERT INTO wiki_details (file_path, entry_id, chapter_index, category, content) VALUES (?, 'teodor', 1, 'trait', 'Robs the mint')", [FP]);
  store.addWikiRelationship(db, FP, { sourceId: "teodor", targetId: "mara-venn", relation: "blackmails", sinceChapter: 1 });
  const before = dump(db);
  const original = replies[2];
  replies[2] = { ...(original as object), entity_merges: [{ source_id: "teodor", target_id: "joss" }] };
  try {
    await ingest(2);
  } finally {
    replies[2] = original;
  }
  assert.equal(store.getWikiEntry(db, FP, "teodor"), null);
  const text = (f: Frontier) => svc.getEntity(FP, "joss", f)!.description!;
  assert.doesNotMatch(text(at(1)), /Grey Fox/);
  assert.match(text(at(2)), /Grey Fox/);
  const shows = (f: Frontier) => {
    const e = svc.getEntity(FP, "joss", f)!;
    const wiki = svc.wiki(FP, f).relationships.some((x) => x.relation === "blackmails");
    return [e.details.some((d) => d.content === "Robs the mint"), e.relationships.some((x) => x.relation === "blackmails"), wiki];
  };
  assert.deepEqual(shows(at(1)), [false, false, false]);
  assert.deepEqual(shows(at(2)), [true, true, true]);
  // Clearing the chapter that revealed it gives the other entry its description back.
  clearChapterKnowledge(db, FP, 2);
  assert.equal(dump(db), before);
  assert.equal(svc.getEntity(FP, "teodor", at(1))!.description, "The Grey Fox.");
  db.close();
});

// ── Existing data ───────────────────────────────────────────────────────────

test("migration: an existing wiki keeps every row, is not analysed again, and gains page reads", async () => {
  const db = await openDb(3);
  store.upsertWikiMeta(db, FP, "Old Book");
  store.upsertWikiEntry(db, { id: "mara", filePath: FP, name: "Mara", type: "character", shortDescription: "Old desc", description: "Old text", firstAppearance: 0, significance: 3 });
  store.upsertWikiEntry(db, { id: "joss", filePath: FP, name: "Joss", type: "character", shortDescription: "Friend", firstAppearance: 0 });
  db.run("INSERT INTO wiki_details (file_path, entry_id, chapter_index, category, content, source_text) VALUES (?, 'mara', 0, 'trait', 'Climbs', 'old quote')", [FP]);
  store.addWikiAliases(db, FP, "mara", [{ alias: "Venn", relevance: 4 }]);
  store.addWikiRelationship(db, FP, { sourceId: "mara", targetId: "joss", relation: "ally", sinceChapter: 0 });
  store.upsertChapterSummary(db, FP, { chapterIndex: 0, summary: "Old summary", keyEvents: "one,two" });
  store.upsertMCStat(db, FP, { key: "gold", category: "currency", name: "Gold", value: "1", isActive: true, chapter: 0 });
  store.setMCEntityId(db, FP, "mara");
  store.upsertArc(db, FP, { id: "arc", name: "Arc", status: "resolved", startChapter: 0, endChapter: 2 });
  db.run("INSERT INTO knowledge_runs VALUES (?, ?, 0, 101, 'done', '{\"v\":0}', 1)", [FP, chapters[0].id]);
  const tables = ["wiki_entries", "wiki_details", "wiki_aliases", "wiki_relationships", "wiki_chapter_summaries", "wiki_mc_stats", "wiki_arcs", "wiki_meta", "knowledge_runs"];
  const before = tables.map((t) => db.all(`SELECT * FROM ${t}`));

  assert.deepEqual(runMigrations(db, [{ area: "knowledge", migrations: knowledgeMigrations }], silent).errors, []);
  tables.forEach((t, i) => {
    const after = db.all(`SELECT * FROM ${t}`);
    assert.equal(after.length, before[i].length, t);
    before[i].forEach((row, n) => {
      for (const [k, v] of Object.entries(row)) if (k !== "first_chapter") assert.deepEqual(after[n][k], v, `${t}.${k}`);
    });
  });

  assert.ok(KNOWLEDGE_TASK_VERSION > 101);
  const r = await ingestChapter(
    { db, lane: new KnowledgeLane(), getChapter: (fp, i) => books.getChapter(fp, i), complete: async () => assert.fail("must not call the model") },
    { filePath: FP, chapterIndex: 0, signal: new AbortController().signal },
  );
  assert.equal(r.status, "unchanged");

  const svc = createKnowledgeService({ db, books, spoilerMode: () => "frontier" });
  const mara = svc.getEntity(FP, "mara", at(0))!;
  assert.equal(mara.description, "Old text");
  assert.equal(mara.details[0].source, "old quote");
  const wiki = svc.wiki(FP, at(0));
  assert.deepEqual(wiki.summaries[0].keyEvents, ["one", "two"]);
  assert.equal(wiki.mc!.stats[0].value, "1");
  assert.equal(wiki.arcs[0].status, "active", "the ending stays hidden");
  const scene = await svc.scene(FP, { chapterIndex: 1, paraId: chapters[1].paras[0].id });
  assert.deepEqual(scene.present.map((e) => e.id), ["mara"]);
  assert.equal(scene.scene, undefined);
  assert.equal(scene.hasKnowledge, false);
  // A stat updated after the upgrade keeps its old value at the old frontier.
  await build(db, [1]);
  assert.deepEqual([0, 1].map((c) => svc.wiki(FP, at(c)).mc!.stats[0].value), ["1", "9"]);
  db.close();
});

// ── Page reads ──────────────────────────────────────────────────────────────

test("scene: shows who is on the page and never runs ahead of it", async () => {
  const db = await openDb();
  const { svc } = await build(db);
  const p = chapters[1].paras.map((x) => x.id);
  const page = (from: number, to: number, frontier = at(0)) => svc.scene(FP, { chapterIndex: 1, paraId: p[from], endParaId: p[to], frontier });

  const first = await page(0, 1);
  assert.deepEqual(first.present.map((e) => [e.id, e.onPage, e.mentions, e.previousChapter]), [["mara-venn", true, 1, 0]]);
  assert.equal(first.scene!.title, "The empty harbour");
  assert.equal(first.scene!.time, "the next morning");
  assert.equal(first.scene!.summary, undefined);
  assert.equal(first.mc!.stats[0].value, "5");

  const second = await page(2, 3);
  assert.equal(second.scene!.title, "Below deck");
  const teodor = second.present.find((e) => e.id === "teodor")!;
  assert.equal(teodor.isNew, true);
  assert.equal(teodor.shortDescription, "", "the wiki line already knows the twist");
  assert.deepEqual(teodor.aliases, []);
  assert.deepEqual(teodor.facts.map((d) => d.content), ["Broke the sword"]);
  assert.equal(second.present.find((e) => e.id === "mara-venn")!.onPage, false);

  const third = await page(3, 4);
  assert.equal(third.present.find((e) => e.id === "teodor")!.facts[0].content, "Is the Grey Fox");
  assert.equal(third.present.find((e) => e.id === "joss")!.shortDescription, "Mara's friend.", "still what was known before the chapter");
  assert.deepEqual(third.relationships.map((r) => [r.sourceId, r.targetId, r.relation]), [["mara-venn", "joss", "ally"]]);
  assert.deepEqual(third.arcs.map((a) => a.status), ["setup"]);

  // Re-reading after finishing: everything learned is shown.
  const again = await page(2, 3, at(1));
  assert.equal(again.scene!.summary, "Teodor breaks the sword.");
  assert.equal(again.present.find((e) => e.id === "teodor")!.shortDescription, "Secretly the Grey Fox.");
  assert.equal(db.all("SELECT 1 FROM wiki_scenes WHERE chapter_index = 1").length, 2, "scenes that are not in the text are dropped");
  db.close();
});

test("scene: a name that reveals an identity later in the chapter is not linked early", async () => {
  const db = await openDb();
  const { svc } = await build(db);
  svc.applyEdits(FP, [{ op: "alias", id: "joss", aliases: ["Grey Fox"], asOfChapter: 1 }, { op: "delete", id: "teodor" }]);
  const last = chapters[1].paras[4].id;
  const s = await svc.scene(FP, { chapterIndex: 1, paraId: last, frontier: at(0) });
  assert.equal(s.present.find((e) => e.id === "joss")!.mentions, 1);
  const done = await svc.scene(FP, { chapterIndex: 1, paraId: last, frontier: at(1) });
  assert.equal(done.present.find((e) => e.id === "joss")!.mentions, 2);
  db.close();
});

test("mentions: per chapter, up to the frontier paragraph", async () => {
  const db = await openDb();
  const { svc } = await build(db);
  assert.deepEqual(await svc.mentions(FP, "joss", OFF), {
    total: 5,
    chapters: [
      { chapter: 0, count: 2, firstParaId: chapters[0].paras[1].id },
      { chapter: 1, count: 1, firstParaId: chapters[1].paras[4].id },
      { chapter: 2, count: 2, firstParaId: chapters[2].paras[0].id },
    ],
  });
  assert.equal((await svc.mentions(FP, "joss", at(0, chapters[1].paras[3].id))).total, 2);
  assert.equal((await svc.mentions(FP, "joss", at(0, chapters[1].paras[4].id))).total, 3);
  assert.deepEqual(await svc.mentions(FP, "teodor", at(0)), { total: 0, chapters: [] });
  db.close();
});
