/** Full-cast read-aloud: finding lines, attributing them, casting voices, clips, task and storage. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { openSqlJsDb } from "./db/sqljs";
import { runMigrations } from "./db/migrate";
import { createTaskContext } from "./ai/testing";
import { speakersTask } from "./ai/tasks/speakers";
import { numberQuotes } from "./ai/prompts/speakers";
import { speechMigrations } from "./speech/schema";
import { listCast, saveCast } from "./speech/store";
import { castSpeakers, findMember, pickVoice, planClips, profileFromEntity, type VoiceOption } from "./shared/speech/cast";
import { chunkCastParas, prepareCastParas, resolveLines, toSpeakersParas } from "./shared/speech/chapter";
import { attributeByTags, matchRoster, quotesOf, speakerBadges, splitDialogue } from "./shared/speech/dialogue";
import type { CastMember, SpeakersInput } from "./shared/speech/types";
import type { RenderedPara } from "./shared/pipeline/types";

const quoted = (t: string) => quotesOf(splitDialogue(t)).map((s) => t.slice(s.start, s.end));
const para = (id: string, html: string, speech = html.replace(/<span[^>]*data-tts-skip[^>]*>[^<]*<\/span>/g, "").replace(/<[^>]+>/g, "")): RenderedPara =>
  ({ id, sourceIndex: 0, hidden: false, covers: [id], html, text: speech, speech: { text: speech, tokens: [] } });

const VOICES: VoiceOption[] = [
  ["en-US-AnaNeural", "Female"], ["en-US-AvaNeural", "Female"], ["en-US-AvaMultilingualNeural", "Female"], ["en-US-EmmaNeural", "Female"],
  ["en-GB-SoniaNeural", "Female"], ["en-US-ChristopherNeural", "Male"], ["en-US-GuyNeural", "Male"], ["en-GB-RyanNeural", "Male"], ["fr-FR-HenriNeural", "Male"],
].map(([shortName, gender]) => ({ shortName, gender, locale: shortName.slice(0, 5) }));
const NARRATOR = "en-US-ChristopherNeural";

test("splitDialogue covers the text and finds every kind of quote", () => {
  const t = "“Run,” said Mara. “Now!”";
  assert.equal(splitDialogue(t).map((s) => t.slice(s.start, s.end)).join(""), t);
  assert.deepEqual(quoted(t), ["“Run,”", "“Now!”"]);
  assert.deepEqual(quoted('He said "yes" and "no."'), ['"yes"', '"no."']);
  assert.deepEqual(quoted("「行くぞ」と彼は言った。"), ["「行くぞ」"]);
  assert.deepEqual(quoted("«Bonjour», dit-il."), ["«Bonjour»"]);
  assert.deepEqual(quoted("“This speech goes on"), ["“This speech goes on"], "left open: continues in the next paragraph");
  assert.deepEqual(quoted("‘I don’t know,’ he said. ‘The boys’ coats are gone.’"), ["‘I don’t know,’", "‘The boys’ coats are gone.’"]);
  assert.deepEqual(quoted("The boys’ coats weren’t there, 'tis true."), [], "apostrophes are not quotes");
  assert.deepEqual(quoted("“He said ‘go,’ so I went.”"), ["“He said ‘go,’ so I went.”"], "nested quotes stay inside");
  assert.deepEqual(quoted("No speech here."), []);
});

test("tags, badges and turn-taking attribute lines without AI", () => {
  const roster = [{ id: "e1", names: ["Elizabeth Bennet", "Lizzy"] }, { id: "e2", names: ["Fitzwilliam Darcy", "Mr. Darcy"] }];
  const go = (...texts: string[]) => attributeByTags(texts.map((text) => ({ text, spans: splitDialogue(text) })), roster);
  assert.deepEqual(go("“Hello,” said Lizzy. “Sit down.”"), [["Elizabeth Bennet", "Elizabeth Bennet"]]);
  assert.deepEqual(go("“No,” Mr. Darcy replied."), [["Fitzwilliam Darcy"]]);
  assert.deepEqual(go("Rowan quietly said, “Wait.”"), [["Rowan"]], "a name the wiki doesn't know yet");
  assert.deepEqual(go("“Wait,” he said."), [[undefined]], "a pronoun names nobody");
  assert.deepEqual(go("“One,” said Lizzy.", "“Two,” said Darcy.", "“Three.”", "“Four.”"), [["Elizabeth Bennet"], ["Fitzwilliam Darcy"], ["Elizabeth Bennet"], ["Fitzwilliam Darcy"]]);
  assert.deepEqual(go("“One,” said Lizzy.", "“Two,” said Darcy.", "The clock struck.", "“Three.”")[3], [undefined], "narration breaks the exchange");
  assert.equal(matchRoster("Bennet", [...roster, { id: "e3", names: ["Jane Bennet"] }]), null, "a shared surname is ambiguous");

  const html = '<span class="ai-fmt-dialogue-a" data-tts-skip>Mara</span> “Hold on.”';
  const [p] = prepareCastParas([para("p1", html)]);
  assert.equal(speakerBadges(html)[0].name, "Mara");
  assert.deepEqual(resolveLines([p], {}, []).get("p1"), ["Mara"]);
});

test("voices: right gender and language, nobody shares one until they run out, never the narrator's", () => {
  const names = ["A", "B", "C", "D", "E", "F"];
  const cast = castSpeakers(names.map((name) => ({ name, gender: "male", age: "adult" })), [], { roster: [], voices: VOICES, narrator: NARRATOR });
  assert.deepEqual(cast.slice(0, 2).map((c) => c.voice), ["en-US-GuyNeural", "en-GB-RyanNeural"], "own accent first");
  assert.ok(cast.every((c) => c.voice !== NARRATOR && c.voice.startsWith("en-")));
  assert.equal(new Set(cast.map((c) => `${c.voice}|${c.pitch}`)).size, names.length, "shared voices differ in pitch");
  assert.equal(pickVoice({ gender: "female", age: "child" }, VOICES, NARRATOR, []).voice, "en-US-AnaNeural");
  assert.deepEqual(castSpeakers([{ name: "A", gender: "male", age: "adult" }], [], { roster: [], voices: [], narrator: NARRATOR }), [], "waits for the voice list");
});

test("cast is stable, follows wiki names, and never touches a voice the reader chose", () => {
  const roster = [{ id: "e1", names: ["Elizabeth Bennet", "Lizzy"] }];
  const opts = { roster, voices: VOICES, narrator: NARRATOR };
  const [lizzy] = castSpeakers([{ name: "Lizzy", gender: "female", age: "adult" }], [], { ...opts, roster: [] });
  assert.equal(lizzy.key, "lizzy");
  // The wiki learns her full name: same row, same voice.
  const [linked] = castSpeakers([{ name: "Elizabeth Bennet", gender: "female", age: "adult" }], [lizzy], opts);
  assert.deepEqual([linked.key, linked.voice, linked.entityId], ["lizzy", lizzy.voice, "e1"]);
  assert.deepEqual(castSpeakers([{ name: "Lizzy", gender: "female", age: "adult" }], [linked], opts), [], "nothing left to change");
  assert.equal(findMember("Elizabeth", [linked], roster)?.key, "lizzy");

  // The narrator takes her voice: she moves, unless the reader pinned it.
  const narrator = linked.voice;
  assert.notEqual(castSpeakers([{ name: "Lizzy", gender: "female", age: "adult" }], [linked], { ...opts, narrator })[0].voice, narrator);
  assert.deepEqual(castSpeakers([{ name: "Lizzy", gender: "female", age: "adult" }], [{ ...linked, pinned: true }], { ...opts, narrator }), []);

  // Gender learned later fixes the voice.
  const [ro] = castSpeakers([{ name: "Rowan", gender: "unknown", age: "unknown" }], [], opts);
  const [ro2] = castSpeakers([{ name: "Rowan", gender: "male", age: "adult" }], [ro], opts);
  assert.equal(VOICES.find((v) => v.shortName === ro2.voice)?.gender, "Male");
});

test("planClips merges same-voice neighbours, keeps the text whole and falls back to the narrator", () => {
  const text = "“Run,” said Mara. “Now!” … “Why?”";
  const mara: CastMember = { key: "mara", name: "Mara", gender: "female", age: "adult", voice: "en-US-AvaNeural", pitch: 0, pinned: false };
  const memberOf = (n: string) => (n === "Mara" ? mara : null);
  const clips = planClips(text, splitDialogue(text), ["Mara", "Mara", undefined], NARRATOR, memberOf);
  assert.deepEqual(clips.map((c) => [text.slice(c.start, c.end), c.speaker]), [["“Run,”", "mara"], [" said Mara. ", null], ["“Now!” … ", "mara"], ["“Why?”", null]]);
  assert.equal(clips.map((c) => text.slice(c.start, c.end)).join(""), text);
  assert.equal(planClips("Just narration.", splitDialogue("Just narration."), [], NARRATOR, memberOf).length, 1);
});

test("chunks skip pages without speech, and pronunciation changes keep the lines matched", () => {
  const paras = prepareCastParas([
    para("p1", "“Hi,” said Kaede.", "“Hi,” said Kah-eh-day."),
    para("p2", "“One.”", "One."),
    para("p3", "x".repeat(8000)),
    para("p4", "“Bye.”"),
  ]);
  assert.ok(paras[0].speechSpans);
  assert.equal(paras[1].speechSpans, null, "no guess when the spoken lines differ from the page");
  assert.deepEqual(chunkCastParas(paras).map((c) => c.map((p) => p.id)), [["p1", "p2"], ["p4"]]);
  assert.deepEqual(resolveLines(paras, { p1: [""], p4: [null] }, []).get("p1"), ["Kaede"], "an unsure answer falls back to the tag");
  assert.deepEqual(resolveLines(paras, { p1: [null] }, []).get("p1"), [null], "not speech");
});

test("chapter.speakers numbers lines across paragraphs and maps the answer back", async () => {
  const paras = toSpeakersParas(prepareCastParas([para("p1", "“Run,” said Mara. “Now!”"), para("p2", "The sign read “Closed”."), para("p3", "“Who?”")]));
  assert.equal(numberQuotes(paras), "[[1]]“Run,” said Mara. [[2]]“Now!”\n\nThe sign read [[3]]“Closed”.\n\n[[4]]“Who?”");
  const input: SpeakersInput = { book: "B", paras, roster: [["Mara", "The Fox"]], known: [], before: [] };
  const { ctx, provider } = createTaskContext({ task: "chapter.speakers" });
  provider.enqueue(JSON.stringify({ lines: { 1: "Mara", 2: "Mara", 3: "narrator", 4: "?" }, speakers: [{ name: "mara", gender: "Female", age: "ancient" }] }));
  const out = await speakersTask.run(input, ctx);
  assert.deepEqual(out, { lines: { p1: ["Mara", "Mara"], p2: [null], p3: [""] }, speakers: [{ name: "Mara", gender: "female", age: "unknown" }] });
  assert.ok(provider.calls[0].messages[1].content.includes("- Mara / The Fox"));
  const k = (i: SpeakersInput) => speakersTask.key(i, {} as never);
  assert.equal(k(input), k({ ...input, roster: [], known: ["Mara"] }), "a growing wiki does not re-run a page");
  assert.notEqual(k(input), k({ ...input, paras: paras.slice(1) }));
});

test("wiki facts win over pronouns, and superseded facts are ignored", () => {
  const d = (category: string, content: string, superseded = false) => ({ category, content, superseded });
  assert.deepEqual(profileFromEntity({ shortDescription: "He guards his gate.", details: [] }), { gender: "male", age: "unknown" });
  assert.deepEqual(profileFromEntity({ shortDescription: "He guards the gate.", details: [d("gender", "male", true), d("gender", "female"), d("age", "elderly")] }), { gender: "female", age: "elderly" });
  assert.equal(profileFromEntity({ shortDescription: "A swordfighter.", details: [] }).gender, "unknown");
});

test("voice_cast round-trips per book", async () => {
  const db = await openSqlJsDb();
  assert.deepEqual(runMigrations(db, [{ area: "speech", migrations: speechMigrations }], () => {}).errors, []);
  const m: CastMember = { key: "mara", name: "Mara", entityId: "e1", gender: "female", age: "adult", voice: "en-US-AvaNeural", pitch: -14, pinned: false };
  assert.deepEqual(saveCast(db, "/a", [m]), [m]);
  assert.deepEqual(saveCast(db, "/a", [{ ...m, voice: "en-US-EmmaNeural", pinned: true }]), [{ ...m, voice: "en-US-EmmaNeural", pinned: true }]);
  assert.deepEqual(listCast(db, "/b"), []);
  db.close();
});
