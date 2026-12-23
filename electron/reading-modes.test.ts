/**
 * Reading modes: what an edit may and may not do to the author's text, emphasis through a rewrite,
 * paragraphs left word for word, and the notes on the author's voice.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createMemoryArtifactStore, createTaskContext, fakeBooks, makeSourceChapter } from "./ai/testing";
import { rewriteProblem, vocabularyOf } from "./ai/tasks/rewrite-guards";
import { fromMarked, stripMarks, toMarked } from "./ai/tasks/rewrite-marks";
import { BOOK_CHAPTER_ID, voicePassages, type VoiceNotes } from "./ai/tasks/voice";
import { runRewrite, type RewriteInput } from "./ai/tasks/condense";
import { authorWords, scaleOffset, sourceTextOf } from "./shared/pipeline/source-selection";
import { verbatimParaIds } from "./shared/pipeline/protected";
import { READING_MODES, REWRITE_MODES, isReadingMode } from "./shared/pipeline/reading-modes";
import type { RewriteMode, SourceChapter } from "./shared/pipeline/types";
import type { CompletionRequest } from "./ai/client";

const CHAPTER = [
  "I hadn't slept. Not really. I'd lain there on the cold stone floor and I had listened to the rain as it came down on the roof, and I had thought about all of the ways that tomorrow could possibly go wrong, and there were, as it turned out, quite a lot of ways that tomorrow could go wrong.",
  "“You look like death,” Mara said, and she sat herself down next to me on the bench. She was holding 2 bowls of soup in her hands. “Eat.”",
  "The gate it was opened by the guard who's face was very angry at the us, and he was shouting with loud voice that the time of the entering has already been finished since the one hour ago.",
  "I used [Shadow Step] and I came out from the shadow that was behind him, and it cost me 40 mana, which was nearly all the mana that I had left to me at that point.",
];
const vocabulary = vocabularyOf(CHAPTER);
const check = (mode: RewriteMode, i: number, edit: string) => rewriteProblem({ mode, source: CHAPTER[i], edit, vocabulary });

test("guards: edits in the author's own words pass", () => {
  assert.equal(check("concise", 0, "I hadn't slept. Not really. I'd lain on the cold stone floor, listened to the rain on the roof, and thought about all the ways tomorrow could go wrong. There were, as it turned out, quite a lot of ways."), null);
  assert.equal(check("brief", 0, "I hadn't slept. Not really. I'd listened to the rain and thought about all the ways tomorrow could go wrong. There were quite a lot."), null);
  assert.equal(check("concise", 1, "“You look like death,” Mara said, and sat down next to me, holding 2 bowls of soup. “Eat.”"), null);
  assert.equal(check("brief", 1, "“You look like death,” Mara said. She had 2 bowls of soup. “Eat.”"), null);
  assert.equal(check("clean", 2, "The gate was opened by a guard whose face was very angry. He shouted at us in a loud voice that the time for entering had finished an hour ago."), null);
  assert.equal(check("concise", 3, "I used [Shadow Step] and came out of the shadow behind him. It cost me 40 mana, nearly all I had left."), null);
});

test("guards: summaries, additions and borrowed voices are turned away", () => {
  assert.match(check("concise", 0, "I hadn't slept, thinking about tomorrow.")!, /summary/);
  assert.match(check("clean", 0, "Sleep had eluded me entirely. Upon the frigid flagstones I reclined, attending to the melancholy percussion of rainfall overhead, contemplating the myriad catastrophes that the approaching dawn might conceivably engender for someone foolish enough to welcome its arrival.")!, /too many words/);
  assert.match(check("concise", 0, "He hadn't slept. Not really. He'd lain on the cold stone floor, listened to the rain on the roof, and thought about all the ways tomorrow could go wrong. There were quite a lot of ways.")!, /person changed/);
  assert.match(check("concise", 0, "I hadn't slept. Not really. I'd lain on the cold stone floor, listened to the rain, and thought about all the ways tomorrow could go wrong — and there were quite a lot of ways.")!, /dashes/);
  assert.match(check("concise", 3, "I used [Shadow Step] and came out of the shadow behind him. It cost me nearly all the mana I had left.")!, /number 40 was lost/);
  assert.match(check("concise", 3, "I used [Shadow Walk] and came out of the shadow behind him. It cost me 40 mana, nearly all I had left.")!, /Shadow Walk/);
  assert.match(check("clean", 2, "The gate was opened by Gregor, a guard whose face was very angry, and the guard Gregor shouted at us in a loud voice that the time of entering had finished one hour ago.")!, /gregor/);
  assert.match(check("brief", 1, "“You look like death,” Mara said, and she sat herself down next to me on the bench. She was holding 2 bowls of soup in her hands. She told me: “Eat.”")!, /longer/);
});

test("guards: speech keeps to what each mode allows", () => {
  const line = "“You looks like the death,” Mara said, and she sat down next to me on the bench. “Eat it.”";
  const go = (mode: RewriteMode, edit: string) => rewriteProblem({ mode, source: line, edit, vocabulary });
  const fixed = "“You look like death,” Mara said, and she sat down next to me on the bench. “Eat it.”";
  assert.equal(go("clean", fixed), null, "a mistake in speech may be fixed");
  assert.match(go("concise", fixed)!, /word for word/);
  assert.match(go("clean", "“Good heavens, how tired you seem,” Mara said, and she sat down next to me on the bench. “Eat it.”")!, /reworded/);
  assert.equal(go("brief", "“You looks like the death,” Mara said, and sat down."), null, "Brief may leave a line out");
  assert.match(go("brief", "“You look awful,” Mara said, and sat down.")!, /word for word/);
  assert.match(go("brief", "Mara said I looked like death, and sat down.")!, /at least one/);

  const british = "‘You don’t look well,’ Mara said, and she sat herself down next to me on the cold bench.";
  assert.match(rewriteProblem({ mode: "concise", source: british, edit: "‘You look ill,’ Mara said, and sat down next to me.", vocabulary: vocabularyOf([british]) })!, /word for word/);
  assert.equal(rewriteProblem({ mode: "concise", source: british, edit: "‘You don’t look well,’ Mara said, and sat down next to me.", vocabulary: vocabularyOf([british]) }), null);
});

test("guards: scripts without spaces are measured in characters", () => {
  const source = "他慢慢地走到窗边，静静地看着外面不停落下的雨，心里想着明天可能会发生的所有事情。";
  assert.match(rewriteProblem({ mode: "concise", source, edit: "他看雨。", vocabulary: vocabularyOf([source]) })!, /summary/);
});

test("emphasis: italics and bold survive, in the paragraph's own tags", () => {
  const html = `<p class="noindent">He was <em>so </em>tired &amp; <strong>angry</strong>.</p>`;
  const m = toMarked(html, "He was so tired & angry.");
  assert.deepEqual(m, { text: "He was *so* tired & **angry**.", marked: true });
  assert.equal(stripMarks(m.text), "He was so tired & angry.");
  assert.equal(fromMarked("He was *so* tired.", true, html), `<p class="noindent">He was <em>so</em> tired.</p>`);
  assert.equal(fromMarked("*so tired <b>", true, html), `<p class="noindent">so tired &lt;b&gt;</p>`, "an unpaired mark is dropped, html is text");
  assert.deepEqual(toMarked("<p>2 * 3 is <em>6</em></p>", "2 * 3 is 6"), { text: "2 * 3 is 6", marked: false });
  assert.equal(fromMarked("a", false, "<span>x</span>"), "<p>a</p>");
  assert.equal(fromMarked("a", false, "<blockquote><p>x</p></blockquote>"), "<blockquote><p>a</p></blockquote>");
});

test("word for word: system messages, stats, verse and scene breaks; not ordinary prose", () => {
  const p = (text: string, html = `<p>${text}</p>`) => ({ id: text, kind: "text" as const, text, html });
  const kept = ["[You have gained a level!]", "【Quest complete】", "Strength: 14 (+2)", "HP 120/200", "+50 XP", "* * *", "HP: 80 / 100"].map((t) => p(t));
  const prose = ["He had 3 coins left.", "“[Fireball]!” she shouted, and ran.", "I used [Fireball] twice.", "There was one rule: never look back.", "Chapter one of my life."].map((t) => p(t));
  const verse = p("Roses are red Violets are blue", "<p>Roses are red<br>Violets are blue</p>");
  assert.deepEqual([...verbatimParaIds([...kept, ...prose, verse])], [...kept.map((x) => x.id), verse.id]);
});

const inputOf = (ch: SourceChapter, mode: RewriteMode): RewriteInput => ({
  mode, book: "Test Book", sourceHash: ch.sourceHash,
  paras: ch.paras.map((p) => ({ id: p.id, kind: p.kind, text: p.text, html: p.html })),
});
const isRewrite = (req: CompletionRequest) => req.messages.at(-1)!.content.includes('{"paras"');
const parasOf = (req: CompletionRequest) => {
  const t = req.messages.at(-1)!.content;
  return (JSON.parse(t.slice(t.lastIndexOf('{"paras"'))) as { paras: Record<string, string> }).paras;
};

test("task: only the paragraphs that failed are sent again, with the reason", async () => {
  const ch = makeSourceChapter(0, [...CHAPTER, "[You have gained a level!]"]);
  const { ctx, provider } = createTaskContext({ task: "chapter.condense" });
  const good = [
    "I hadn't slept. Not really. I'd lain on the cold stone floor, listened to the rain on the roof, and thought about all the ways tomorrow could go wrong. There were, as it turned out, quite a lot of ways.",
    "“You look like death,” Mara said, and sat down next to me, holding 2 bowls of soup. “Eat.”",
    "The gate it was opened by the guard who's face was very angry at the us, and he was shouting that the time of the entering has been finished since one hour ago.",
  ];
  provider.enqueue(
    JSON.stringify({ paras: { 1: good[0], 2: good[1], 3: good[2], 4: "I used my skill and appeared behind him." } }),
    JSON.stringify({ paras: { 1: "I used [Shadow Step] and came out of the shadow behind him. It cost me 40 mana, nearly all I had left." } }),
  );
  const out = await runRewrite(inputOf(ch, "concise"), ctx);
  assert.deepEqual(Object.values(parasOf(provider.calls[0])), CHAPTER, "the system message is never sent");
  assert.deepEqual(Object.values(parasOf(provider.calls[1])), [CHAPTER[3]]);
  assert.match(provider.calls[1].messages.at(-1)!.content, /\[Shadow Step\] must be kept|summary/);
  assert.equal(out.stats.rewritten, 4);
  assert.deepEqual(out.paras[ch.paras[4].id], { html: ch.paras[4].html });
});

test("task: everything drawn as a game card stays word for word, in books that use them", async () => {
  const card = ["Quest: The Drowned Bell", "Objective: Bring the bell back to the harbour master before the winter fleet sails", "Reward: 400 gold, a favour", "Title: Warden of the Low Tide"];
  const ch = makeSourceChapter(0, [CHAPTER[0], ...card, CHAPTER[1]]);
  const run = async (game: RewriteInput["game"]) => {
    const { ctx, provider } = createTaskContext({ task: "chapter.condense" });
    provider.respondTo("chapter.condense", (req) => JSON.stringify({ paras: isRewrite(req) ? parasOf(req) : {} }));
    const out = await runRewrite({ ...inputOf(ch, "clean"), game }, ctx);
    return { sent: provider.calls.filter(isRewrite).flatMap((c) => Object.values(parasOf(c))), out };
  };
  const on = await run({ active: true });
  assert.deepEqual(on.sent, [CHAPTER[0], CHAPTER[1]]);
  for (const p of ch.paras.slice(1, 5)) assert.deepEqual(on.out.paras[p.id], { html: p.html });
  assert.ok((await run({ active: false })).sent.length > 2, "an ordinary book is reworded as before");
});

test("quotes: a selection across the lines of a game card is kept whole", () => {
  const source = [{ id: "a", text: "[Quest: The Drowned Bell of the Harbour]" }, { id: "b", text: "Objective: Bring the bell back" }, { id: "c", text: "Jin ran." }];
  const picked = "The Drowned Bell of the Harbour]\nObjective: Bring";
  assert.equal(authorWords(sourceTextOf(source, ["a", "b"])!, picked), null, "already the author's words");
  assert.notEqual(authorWords(source[0].text, picked), null, "the first line alone would have cut it short");
  assert.equal(sourceTextOf(source, ["x"]), undefined);
});

test("voice: noted once per book, stored, and given to every rewrite", async () => {
  const long = (n: number) => makeSourceChapter(n, Array.from({ length: 12 }, (_, k) => `${CHAPTER[0]} Number ${n} ${k}.`));
  const chapters = [makeSourceChapter(9, ["Copyright."]), long(1), long(2), long(3), long(4)];
  assert.equal(voicePassages(chapters).length, 3);
  assert.ok(voicePassages(chapters).every((p) => p.length <= 2500 && !p.includes("Copyright")));

  const artifacts = createMemoryArtifactStore();
  const run = async (i: number) => {
    const t = createTaskContext({ task: "chapter.condense", scope: { filePath: "/b.epub", chapterIndex: i }, services: { artifacts, books: fakeBooks({ "/b.epub": chapters }) } });
    t.provider.respondTo("chapter.condense", (req) => JSON.stringify(isRewrite(req) ? { paras: parasOf(req) } : { notes: ["First person, past tense.", "Dry asides.", "Fragments: \"Not really.\""] }));
    await runRewrite(inputOf(chapters[i], "clean"), t.ctx);
    return t.provider.calls;
  };
  const first = await run(1);
  assert.equal(first.filter((c) => !isRewrite(c)).length, 1);
  assert.match(first.at(-1)!.messages[0].content, /HOW THIS AUTHOR WRITES:\n- First person, past tense\./);
  assert.deepEqual(artifacts.get<VoiceNotes>("/b.epub", BOOK_CHAPTER_ID, "voice")!.data.notes.length, 3);
  const second = await run(2);
  assert.equal(second.filter((c) => !isRewrite(c)).length, 0, "the second chapter reuses them");
  assert.match(second[0].messages[0].content, /Dry asides\./);
});

test("voice: a failed look at the author's style never blocks the rewrite", async () => {
  const ch = makeSourceChapter(0, CHAPTER);
  const t = createTaskContext({ task: "chapter.condense", scope: { filePath: "/b.epub", chapterIndex: 0 }, services: { artifacts: createMemoryArtifactStore(), books: fakeBooks({ "/b.epub": [ch] }) } });
  t.provider.respondTo("chapter.condense", (req) => (isRewrite(req) ? JSON.stringify({ paras: parasOf(req) }) : "sorry, no"));
  const out = await runRewrite(inputOf(ch, "clean"), t.ctx);
  assert.equal(Object.keys(out.paras).length, CHAPTER.length);
});

test("modes: every rewrite mode is offered, after the original", () => {
  assert.deepEqual(READING_MODES.map((m) => m.id), ["off", ...REWRITE_MODES]);
  assert.ok(isReadingMode("brief") && !isReadingMode("short"));
});

test("a mark made in a reworded paragraph keeps the author's words", () => {
  const source = "He was, in point of fact, walking very slowly down the old road toward the harbour that evening.";
  const own = authorWords(source, "He was walking slowly down the road toward the harbour");
  assert.ok(own);
  assert.equal(source.slice(own.start, own.end), own.text);
  assert.match(own.text, /walking very slowly down the old road/);
  assert.equal(authorWords("The rain stopped. There was an old smell of tar, and somewhere a dog barked. She left.", "There was a smell of tar and a dog barked.")?.text,
    "There was an old smell of tar, and somewhere a dog barked.", "whole sentences stay whole");
  assert.equal(authorWords(source, "walking very slowly"), null, "already the author's");
  assert.equal(authorWords(source, "Nothing alike whatsoever, sorry"), null, "nowhere to be found");
});

test("the place in a paragraph carries over between wordings", () => {
  assert.equal(scaleOffset(200, 400, 200), 100);
  assert.equal(scaleOffset(200, 400, 400), 200);
  assert.equal(scaleOffset(200, undefined, 100), 200, "saved by an older version");
  assert.equal(scaleOffset(399, 400, 10), 9, "never past the end");
  assert.equal(scaleOffset(5, 10, 0), 5);
});
