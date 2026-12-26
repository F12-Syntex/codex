/** Chapter heat: when chapters are scored, what the model is told, and that nothing unread is. */

import test from "node:test";
import assert from "node:assert/strict";
import { openSqlJsDb } from "./db/sqljs";
import { runMigrations } from "./db/migrate";
import { createTestRuntime, fakeBooks, fakeKnowledge, flush, makeSourceChapter } from "./ai/testing";
import { heatMigrations } from "./heat/schema";
import { batches, HeatService, isStory } from "./heat/service";
import { HeatStore } from "./heat/store";
import { createHeatTask, readScores } from "./heat/task";
import { clampHeat, heatOf, heatWord } from "./shared/heat/types";

const FP = "/books/mysteries.epub";
const OTHER = "/books/other.epub";
const chapter = (i: number, title = `Chapter ${i + 1}`) =>
  makeSourceChapter(i, Array.from({ length: 12 }, (_, l) => `Text of part ${i} line ${l}: the lamplighter climbed the long stair and wrote the day down in his ledger again.`), title);

async function setup(readTo: number, opts: { heat?: boolean; ready?: boolean; count?: number } = {}) {
  const db = await openSqlJsDb();
  assert.equal(runMigrations(db, [{ area: "heat", migrations: heatMigrations }], () => {}).errors.length, 0);
  let clock = 1000;
  const store = new HeatStore(db, () => ++clock);
  const chapters = [makeSourceChapter(0, ["Contents"], "Contents"), ...Array.from({ length: opts.count ?? 20 }, (_, i) => chapter(i + 1))];
  const at = { readTo, shownTo: readTo, now: 0 };
  const books = fakeBooks({ [FP]: chapters });
  const task = createHeatTask({ store, bookTitle: () => "Lord of the Mysteries", readTo: () => at.readTo });
  const rt = createTestRuntime({ tasks: [task], services: { books, knowledge: fakeKnowledge() } });
  const changed: string[] = [];
  const service = new HeatService({
    store, scheduler: rt.scheduler,
    getBook: (fp) => books.getBook(fp),
    readTo: () => at.readTo, shownTo: () => at.shownTo,
    prefs: () => ({ heat: opts.heat ?? true }),
    ready: () => opts.ready ?? true,
    pricing: async () => ({ prompt: 1e-6, completion: 5e-6 }),
    changed: (fp) => void changed.push(fp),
    now: () => at.now,
  });
  const prompts = () => rt.provider.calls.map((c) => c.messages.map((m) => m.content).join("\n"));
  const done = async () => { for (let i = 0; i < 200 && service.get(FP).run?.state === "running"; i++) await flush(); };
  return { store, service, rt, at, changed, prompts, done, chapters };
}

test("a finished chapter is scored once, and older ones are left alone", async () => {
  const { service, prompts } = await setup(12);
  await Promise.all([service.finished(FP, 12), service.finished(FP, 12)]);
  await service.finished(FP, 12);
  assert.equal(prompts().length, 1);
  assert.deepEqual(service.get(FP).chapters.map((c) => c.chapterIndex), [12]);
  assert.ok(!prompts()[0].includes("Text of part 11"));
});

test("a small gap behind the finished chapter is filled in the same request", async () => {
  const { service, at, prompts } = await setup(5);
  await service.finished(FP, 5);
  at.readTo = at.shownTo = 8;
  await service.finished(FP, 8);
  assert.equal(prompts().length, 2);
  assert.deepEqual(service.get(FP).chapters.map((c) => c.chapterIndex), [5, 6, 7, 8]);
});

test("nothing is sent when switched off, without a key, for unread chapters or contents pages", async () => {
  for (const opts of [{ heat: false }, { ready: false }]) {
    const s = await setup(5, opts);
    await s.service.finished(FP, 5);
    assert.equal(s.prompts().length, 0);
  }
  const s = await setup(5);
  await s.service.finished(FP, 6);
  await s.service.finished(FP, 0);
  assert.equal(s.prompts().length, 0);
  await assert.rejects(s.service.score(FP, 6), /isn't read yet/);
  await assert.rejects(s.service.set(FP, 6, 90), /isn't read yet/);
  const direct = await s.rt.run({ task: "chapter.heat", input: { filePath: FP, chapters: [6] }, priority: 3 });
  assert.equal(direct.state, "error");
  assert.equal(s.prompts().length, 0);
});

test("a failed score isn't tried again on every page turn, but is later", async () => {
  const { service, rt, at, prompts } = await setup(3);
  rt.provider.respondTo("chapter.heat", () => "not json");
  await service.finished(FP, 3);
  const n = prompts().length;
  await service.finished(FP, 3);
  assert.equal(prompts().length, n);
  at.now = 11 * 60_000;
  await service.finished(FP, 3);
  assert.ok(prompts().length > n);
  assert.equal(service.get(FP).chapters.length, 0);
});

test("the reader's score wins, survives a new one, and later requests learn from it", async () => {
  const { service, store, at, prompts } = await setup(4);
  await service.finished(FP, 4);
  const ai = service.get(FP).chapters[0].ai;
  await service.set(FP, 4, 96);
  store.setReader(OTHER, { id: "x", index: 2, title: "The duel" }, 12);
  assert.equal(heatOf(service.get(FP).chapters[0]), 96);
  await service.score(FP, 4);
  assert.equal(service.get(FP).chapters[0].reader, 96);

  at.readTo = at.shownTo = 5;
  await service.finished(FP, 5);
  const p = prompts().at(-1)!;
  assert.ok(p.includes(`"Chapter 5": reader 96, you ${ai}`));
  assert.ok(p.includes(`"The duel": reader 12`));
  assert.ok(p.includes("Your notes so far: Demo notes."));

  await service.set(FP, 4, null);
  assert.equal(heatOf(service.get(FP).chapters[0]), ai);
  await assert.rejects(service.set(FP, 4, "hot" as unknown as number), /0 to 100/);
});

test("taking back a score on a chapter Codex never scored leaves nothing", async () => {
  const { service } = await setup(4);
  await service.set(FP, 2, 50);
  assert.equal(service.get(FP).chapters.length, 1);
  await service.set(FP, 2, null);
  assert.equal(service.get(FP).chapters.length, 0);
});

test("earlier chapters: the plan counts and prices them, the run scores them in order", async () => {
  const { service, prompts, done, at } = await setup(130, { count: 140 });
  const plan = await service.plan(FP);
  assert.equal(plan.unscored, 130);
  assert.deepEqual(plan.options.map((o) => o.chapters), [25, 100, 130]);
  assert.ok(plan.options.every((o, i, a) => o.costUsd! > (a[i - 1]?.costUsd ?? 0)));

  await service.catchUp(FP, 10);
  assert.equal(service.get(FP).run?.total, 10);
  await done();
  assert.equal(service.get(FP).run?.state, "done");
  assert.deepEqual(service.get(FP).chapters.map((c) => c.chapterIndex), [121, 122, 123, 124, 125, 126, 127, 128, 129, 130]);
  assert.equal(prompts().length, 3);
  assert.equal((await service.plan(FP)).unscored, 120);
  at.shownTo = 124;
  assert.equal(service.get(FP).chapters.length, 4, "someone reading again doesn't see later scores");
});

test("a run stops at the first error and when asked to", async () => {
  const a = await setup(20);
  a.rt.provider.respondTo("chapter.heat", () => "{}");
  await a.service.catchUp(FP, 20);
  await a.done();
  assert.equal(a.service.get(FP).run?.state, "error");
  assert.equal(a.prompts().length, 2, "one request and its one second chance");

  const b = await setup(20);
  await b.service.catchUp(FP, 20);
  b.service.stop(FP);
  await flush(20);
  assert.equal(b.service.get(FP).run?.state, "stopped");
  assert.ok(b.service.get(FP).chapters.length <= 4);
});

test("answers are matched by key and kept in range", () => {
  const two = [{ index: 7 }, { index: 8 }];
  assert.deepEqual(readScores({ chapters: [{ key: "B", heat: "140", reason: " Big\n fight " }, { key: "a", heat: -3 }] }, two), [
    { chapterIndex: 7, heat: 0, reason: "" }, { chapterIndex: 8, heat: 100, reason: "Big fight" },
  ]);
  assert.equal(readScores({ chapters: [{ key: "a", heat: null }] }, two).length, 0);
  assert.equal(clampHeat(""), null);
  assert.equal(heatWord(0), "Quiet");
  assert.equal(heatWord(100), "Blazing");
});

test("batches stay small, and a page with a few words is no chapter", () => {
  assert.deepEqual(batches(Array.from({ length: 9 }, (_, i) => chapter(i))).map((b) => b.length), [4, 4, 1]);
  const long = (i: number) => makeSourceChapter(i, ["word ".repeat(9000)]);
  assert.deepEqual(batches([long(0), long(1), long(2)]).map((b) => b.length), [2, 1]);
  assert.ok(!isStory(makeSourceChapter(0, ["Volume two"])));
  assert.ok(isStory(chapter(1)));
});

test("reading again: open lists are told when more or fewer scores may be shown", async () => {
  const { service, at, changed, store, chapters } = await setup(12);
  for (const i of [3, 4, 5]) store.setReader(FP, chapters[i], 50);
  service.moved(FP);
  assert.deepEqual(changed, [], "nobody has asked for scores yet");
  at.shownTo = 3;
  assert.deepEqual(service.get(FP).chapters.map((c) => c.chapterIndex), [3]);
  service.moved(FP);
  assert.deepEqual(changed, []);
  at.shownTo = 4;
  service.moved(FP);
  assert.deepEqual(changed, [FP]);
  assert.deepEqual(service.get(FP).chapters.map((c) => c.chapterIndex), [3, 4]);
});
