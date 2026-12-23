/** Scene companion: which panels a page calls for, and that they never invent anything. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildScene, isSceneEmpty, mentionsIn, withinFrontier } from "./shared/scene/build";
import { findMood, findStats, findTimeCue, findNames, speaksIn } from "./shared/scene/text";
import type { SceneEntityInfo, SceneInput, SceneKnowledge, ScenePara } from "./shared/scene/types";
import { entityWrapper } from "./shared/pipeline/decorate";

const ent = (id: string, name: string, type: SceneEntityInfo["type"], extra: Partial<SceneEntityInfo> = {}): SceneEntityInfo => ({
  id, name, type, color: "blue", shortDescription: `${name}.`, significance: 2, firstAppearance: 0, lastSeen: 9, ...extra,
});

const knowledge: SceneKnowledge = {
  entities: [
    ent("mira", "Mira", "character", { significance: 5 }),
    ent("tobin", "Tobin", "character", { lastSeen: 2 }),
    ent("ashfall", "Ashfall", "location"),
    ent("harbor", "Saltmere", "location"),
    ent("lantern", "Hollow Lantern", "item"),
    ent("oda", "Oda", "character"),
  ],
  relationships: [
    { sourceId: "mira", targetId: "tobin", relation: "sworn-ally" },
    { sourceId: "tobin", targetId: "mira", relation: "sworn-ally" },
    { sourceId: "mira", targetId: "oda", relation: "rival" },
  ],
  arcs: [
    { id: "a1", name: "The Lantern's debt", description: "Mira owes the Hollow Lantern a name.", status: "active" },
    { id: "a2", name: "Harbor war", description: "Oda's fleet.", status: "active" },
    { id: "a3", name: "Mira's exile", description: "", status: "resolved" },
  ],
  stats: [{ name: "Strength", value: "12" }, { name: "Level", value: "4" }],
  previousSummary: "Mira left Saltmere.",
};

/** Marks `{id|Name}` the way the pipeline does. */
const para = (src: string, cls?: string): ScenePara => {
  const text = src.replace(/\{[^|]+\|([^}]+)\}/g, "$1");
  const inner = src.replace(/\{([^|]+)\|([^}]+)\}/g, (_, id: string, n: string) => {
    const w = entityWrapper(id, "blue");
    return w.open + n + w.close;
  });
  return { text, html: cls ? `<div class="${cls}">${inner}</div>` : `<p>${inner}</p>` };
};

const scene = (paras: ScenePara[], over: Partial<SceneInput> = {}) =>
  buildScene({ paras, first: 0, last: paras.length - 1, chapterStart: false, active: -1, chapterIndex: 10, knowledge, ...over });

test("mentions are read from the pipeline's own entity markup", () => {
  assert.deepEqual(mentionsIn(para("{mira|Mira} ran to {tobin|Tobin}.").html), [{ id: "mira", text: "Mira" }, { id: "tobin", text: "Tobin" }]);
});

test("cast, ties and threads come only from who is on the page", () => {
  const s = scene([para("“Go,” {mira|Mira} said."), para("{tobin|Tobin} raised the {lantern|Hollow Lantern}. {mira|Mira} nodded.")]);
  assert.deepEqual(s.cast.map((c) => [c.id, c.mentions, c.speaks]), [["mira", 2, true], ["tobin", 1, false]]);
  assert.deepEqual(s.ties.map((t) => t.relation), ["sworn ally"], "mirrored rows collapse; Oda is absent");
  assert.deepEqual(s.things.map((t) => t.id), ["lantern"]);
  assert.deepEqual(s.threads.map((t) => t.id), ["a1"], "resolved and unrelated arcs stay out");
});

test("someone long absent is flagged with where they were last", () => {
  const s = scene([para("{tobin|Tobin} and {mira|Mira} waited.")]);
  const by = Object.fromEntries(s.cast.map((c) => [c.id, c.awayFor]));
  assert.deepEqual(by, { mira: null, tobin: 8 });
});

test("place: being somewhere beats naming it, and it carries over between pages", () => {
  const paras = [para("They walked into {ashfall|Ashfall}, far from {harbor|Saltmere}."), para("Rain fell."), para("{mira|Mira} slept.")];
  assert.deepEqual([scene(paras).place?.id, scene(paras).place?.onPage], ["ashfall", true]);
  const later = scene(paras, { first: 1, last: 2 }).place;
  assert.deepEqual([later?.id, later?.onPage], ["ashfall", false]);
  // Nothing from pages ahead of the reader.
  assert.equal(scene([para("Rain."), para("In {ashfall|Ashfall}.")], { first: 0, last: 0 }).place, null);
});

test("previous summary shows on the chapter's first page only", () => {
  const paras = [para("One."), para("Two.")];
  assert.equal(scene(paras, { first: 1, chapterStart: true }).previously, "Mira left Saltmere.");
  assert.equal(scene(paras, { first: 1 }).previously, null);
});

test("stats: page values show what changed; a bare game window falls back to the known sheet", () => {
  const block: ScenePara = {
    text: "Strength 15\nHP 450",
    html: `<div class="ai-fmt-stat-block"><div class="ai-fmt-stat-row"><span class="ai-fmt-stat-label"><span class="ai-fmt-icon ai-fmt-icon-sword"></span>Strength</span><span class="ai-fmt-stat-value">15</span></div><div class="ai-fmt-stat-row"><span class="ai-fmt-stat-label">HP</span><span class="ai-fmt-stat-value">450</span></div></div>`,
  };
  assert.deepEqual(scene([block]).stats, { source: "page", rows: [{ name: "Strength", value: "15", previous: "12" }, { name: "HP", value: "450" }] });
  assert.deepEqual(scene([para("Quest complete!", "ai-fmt-system-msg")]).stats?.source, "known");
  assert.equal(scene([para("{mira|Mira} walked.")]).stats, null);
});

test("stat lines in plain prose are found, but times and dialogue are not", () => {
  const f = (t: string) => findStats([{ text: t, html: `<p>${t}</p>` }]).map((s) => `${s.name}=${s.value}`);
  assert.deepEqual(f("[Strength: 12]"), ["Strength=12"]);
  assert.deepEqual(f("HP: 450/500"), ["HP=450/500"]);
  assert.deepEqual(f("Chapter: 12"), []);
  assert.deepEqual(f("He had one rule: 3 strikes and you were out of the guild forever."), []);
  assert.deepEqual(f("Mira: hello"), []);
});

test("time cues need to open a paragraph", () => {
  const f = (t: string, cls?: string) => findTimeCue([para(t, cls)]);
  assert.deepEqual(f("Three days later, the rain stopped."), { kind: "skip", text: "Three days later" });
  assert.deepEqual(f("Ten years ago the city burned."), { kind: "flashback", text: "Ten years ago" });
  assert.equal(f("The next morning Mira woke.")?.kind, "skip");
  assert.equal(f("Meanwhile, in the harbor")?.kind, "meanwhile");
  assert.equal(f("She had met him ten years ago."), null);
  assert.equal(f("A day like any other."), null);
});

test("mood needs clear evidence", () => {
  const p = (t: string) => [para(t)];
  assert.equal(findMood(p("Swords clashed. She parried, lunged and struck; the enemy roared.")), "battle");
  assert.equal(findMood(p("She smiled. The sword hung on the wall.")), null);
});

test("unknown names: repeated, seen mid-sentence, not already in the wiki", () => {
  const f = (...t: string[]) => findNames(t.map((x) => para(x)), 0, t.length - 1, ["Mira Vale"]).map((n) => n.name);
  assert.deepEqual(f("They found Corvin at the gate.", "Corvin smiled at Mira."), ["Corvin"]);
  assert.deepEqual(f("Suddenly it rained. Suddenly it stopped."), []);
  assert.deepEqual(f("Nobody spoke. Nobody ever spoke."), []);
  assert.deepEqual(f("On Monday they left. It was Monday."), []);
  assert.deepEqual(f("She met Corvin Hale there. Then Corvin Hale left, and Corvin laughed."), ["Corvin Hale"]);
});

test("names without a wiki: speakers count at once, short forms join the full name, places are told apart", () => {
  const paras = [
    "“You came alone,” Mara Venn said.",
    "Captain Ilse Harrow crossed the Drowned Library. Old Penn waited. Old Penn always waited.",
    "They met in the Drowned Library again. Mara laughed, and Ilse Harrow did not.",
    "Later, Corvin spoke.",
  ].map((x) => para(x));
  assert.deepEqual(findNames(paras, 2, 2, []), [
    { name: "Mara Venn", kind: "person" },
    { name: "Drowned Library", kind: "place" },
  ]);
  assert.ok(!findNames(paras, 0, 2, []).some((n) => n.name === "Corvin"), "nothing after the page is read");
  assert.ok(findNames(paras, 0, 1, []).some((n) => n.name === "Old Penn"));
  const s = scene(paras.slice(0, 3), { knowledge: null });
  assert.equal(s.place?.name, "Drowned Library");
  assert.equal(s.hasWiki, false);
  assert.ok(!s.unknownNames.includes("Drowned Library"));
});

test("a short form two names share stays as it is", () => {
  const names = findNames([para("Ilse Harrow said no. They saw Harrow House. Harrow House was dark, and Harrow shivered. She knew Harrow well.")], 0, 0, []).map((n) => n.name);
  assert.ok(names.includes("Harrow") && names.includes("Ilse Harrow") && names.includes("Harrow House"));
});

test("speech is attributed by verb, not by mere presence", () => {
  assert.equal(speaksIn("“No,” said Mira.", ["Mira"]), true);
  assert.equal(speaksIn("“No,” he said. Mira left.", ["Mira"]), false);
  assert.equal(speaksIn("Mira said nothing.", ["Mira"]), false);
});

test("without a wiki the page still works; a plain page shows nothing", () => {
  const s = scene([para("Rain fell on the road.")], { knowledge: null });
  assert.equal(isSceneEmpty(s), true);
  assert.equal(isSceneEmpty(scene([], { knowledge: null })), true);
});

test("a kept wiki read is reused going forward, never back or into stricter gating", () => {
  const f = (chapterIndex: number, mode: "frontier" | "off" = "frontier") => ({ chapterIndex, mode });
  assert.equal(withinFrontier(f(4), f(5)), true);
  assert.equal(withinFrontier(f(5), f(2)), false);
  assert.equal(withinFrontier(f(-1, "off"), f(5)), false);
  assert.equal(withinFrontier(f(5), f(5, "off")), true);
});

test("a long chapter with a big wiki stays inside a frame", () => {
  const entities = Array.from({ length: 1500 }, (_, i) => ent(`e${i}`, `Name${i} House${i}`, i % 5 ? "character" : "location"));
  const paras = Array.from({ length: 400 }, (_, i) => para(`{e${i % 1500}|Name${i % 1500}} walked with {e1|Name1} in the rain for a long while, saying nothing of it.`));
  const k = { ...knowledge, entities };
  const run = () => buildScene({ paras, first: 380, last: 399, chapterStart: false, active: -1, chapterIndex: 10, knowledge: k });
  run();
  const t = performance.now();
  for (let i = 0; i < 10; i++) run();
  assert.ok((performance.now() - t) / 10 < 16, "under 16 ms per page turn");
});

test("an analysed chapter adds first meetings, the place and the time, without repeating known ones", () => {
  const vex = { id: "vex", name: "Vex", type: "character" as const, color: "red", fact: "Carries a broken oar." };
  const mira = { ...vex, id: "mira", name: "Mira" };
  const k: SceneKnowledge = { ...knowledge, newcomers: [vex, mira], setting: { location: "the salt flats", time: "the next morning" } };
  const s = scene([para("Vex waved at {mira|Mira}. Vex laughed. Then Vex left.")], { knowledge: k });
  assert.deepEqual(s.newcomers, [vex], "someone the reader already knows isn't new");
  assert.deepEqual(s.unknownNames, []);
  assert.deepEqual([s.place?.id, s.place?.name], [null, "the salt flats"]);
  assert.deepEqual(s.time, { kind: "when", text: "the next morning" });

  const named = scene([para("Three days later they reached {ashfall|Ashfall}.")], { knowledge: k });
  assert.equal(named.place?.id, "ashfall", "a place the page names wins");
  assert.equal(named.time?.kind, "skip");
});
