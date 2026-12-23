/**
 * Game elements (`shared/pipeline/game.ts`): what is recognised, what is left alone, that no
 * character is lost, and how cards sit with rewrites, AI formatting and the format task.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { gameBlocks, gameCard, gameParaIds, gameProfile, markGameTerms, sameText, type GameBlock, type GamePara } from "./shared/pipeline/game";
import { buildChapter, resolveAnchor, variantKeyOf } from "./shared/pipeline/build";
import { buildSourceChapter } from "./shared/pipeline/source";
import { EMPTY_LEXICON } from "./shared/pipeline/lexicon";
import { sanitizeHtml } from "./shared/pipeline/sanitize";
import { walkText } from "./shared/pipeline/html";
import type { FormatLayer, RewriteLayer } from "./shared/pipeline/types";
import { mapFormatReply, preservesText } from "./ai/tasks/format";
import { findNames, findStats, hasGameWindow } from "./shared/scene/text";

const ON = { active: true };
const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const paras = (...texts: string[]): GamePara[] => texts.map((t, i) => ({ id: `p${i}`, kind: "text", html: `<p>${esc(t)}</p>` }));
const cards = (...texts: string[]) => gameBlocks(paras(...texts), ON);
const shape = (bs: GameBlock[]) => bs.map((b) => `${b.kind}:${b.ids.map((i) => i.slice(1)).join(",")}`);
const squash = (html: string) => walkText(html).text.replace(/\s+/g, "");

test("status screen: one card, bars for pools, a grid for short stats, every character kept", () => {
  const texts = [
    "He looked at the screen.", "Name: Rowan Hale", "Class: [Ember Archer – lvl 16]", "Health Points (HP): 1240/1350", "Stamina: 88%",
    "Strength: 34", "Agility: 61", "Vitality: 40 (+5)", "Wisdom: 38", "He frowned.",
  ];
  const [b, ...rest] = cards(...texts);
  assert.equal(rest.length, 0);
  assert.equal(shape([b])[0], "status:1,2,3,4,5,6,7,8");
  assert.equal(squash(b.html), texts.slice(1, 9).join("").replace(/\s+/g, ""));
  assert.match(b.html, /ai-fmt-game-bar-hp ai-fmt-game-fill-90/);
  assert.match(b.html, /ai-fmt-game-grid/);
  assert.match(b.html, /ai-fmt-game-up">\(\+5\)/);
});

test("level-ups in a row share a card; the prose between ends it", () => {
  assert.deepEqual(shape(cards(
    "[You have leveled up!]", "[You have leveled up!]", "He grinned.",
    "*DING!* Class: [Ember Archer] has reached level 17 – Stat points allocated, +4 free points",
    "'DING!' Race: [Human (F)] has reached level 15",
  )), ["levelup:0,1", "levelup:3,4"]);
});

test("quest box: title, objectives with progress, a bulleted reward list", () => {
  const [b] = cards("Quest: The Hollow King", "Objective: Defeat the king", "Fragments found: 1/4", "Difficulty: A-rank", "Rewards:", "- 500 Gold", "- Skill: Hollow Step", "- +10 Strength", "Failure: Death");
  assert.equal(shape([b])[0], "quest:0,1,2,3,4,5,6,7,8");
  assert.match(b.html, /ai-fmt-game-over">Quest</);
  assert.match(b.html, /ai-fmt-game-fill-25/);
  assert.match(b.html, /ai-fmt-game-is-epic">A-rank/);
});

test("item: the name above the fields titles the card, and rarity colours it", () => {
  for (const name of ["[Fang of the Pale Drake]", "Fang of the Pale Drake"]) {
    const [b, ...rest] = cards("She turned it over.", name, "Rarity: Legendary", "Damage: 118–142", "A dagger carved from a tooth.", "Durability: 94/100");
    assert.equal(rest.length, 0);
    assert.equal(shape([b])[0], "item:1,2,3,4,5");
    assert.match(b.html, /^<div class="ai-fmt-game ai-fmt-game-item ai-fmt-game-is-legendary/);
    assert.match(b.html, /ai-fmt-game-title">Fang of the Pale Drake/);
  }
});

test("other shapes: Chinese brackets, one bracket around a screen, several stats on a line, split tables, tables", () => {
  assert.deepEqual(shape(cards("【Host: Lin Fan】", "【Strength: 210】", "【Agility: 180】")), ["status:0,1,2"]);
  assert.deepEqual(shape(cards("[Name: Jin", "Level: 5", "Traits: Stubborn, late for everything]", "He sighed.")), ["status:0,1,2"]);
  assert.equal((cards("STR 10 | AGI 12 | VIT 9 | INT 14")[0].html.match(/ai-fmt-game-label/g) ?? []).length, 4);
  assert.deepEqual(shape(cards("Strength", "12", "Agility", "9", "He closed it.")), ["status:0,1,2,3"]);
  const table = gameBlocks([{ id: "t", kind: "block", html: "<table><tr><td>Strength</td><td>12</td></tr><tr><td>Agility</td><td>9</td></tr></table>" }], ON);
  assert.match(table[0].html, /ai-fmt-game-table"><table>/);
});

test("before and after, unknown values and inline tags survive", () => {
  const [b] = gameBlocks([
    { id: "a", kind: "text", html: "<p><b>Strength:</b> 8 → <i>10</i> &amp; rising</p>" },
    { id: "b", kind: "text", html: "<p>Level: ???</p>" },
  ], ON);
  assert.ok(b.html.includes("<b>Strength</b>") && b.html.includes("&amp; rising"));
  assert.equal(squash(b.html), "Strength:8→10&risingLevel:???");
});

test("prose stays prose, even in a game novel", () => {
  assert.deepEqual(cards(
    "Level up! That was what he wanted.", "“Level: 5,” she read aloud.", "One thing was clear: he was going to lose 3 fingers.",
    "He said: 12 of them came.", "He had leveled up twice that day and still felt weak.", "You have received a letter, the clerk said.", "[1]", "[sic]", "***",
    "« Bonjour, dit-il. »", "She had only one skill left, and it was on cooldown.", "Status", "The level of the river had reached 3 metres.",
  ), []);
});

test("the book decides: an ordinary novel is never touched", () => {
  const book = (texts: string[]) => [{ paras: texts.map((text) => ({ text })) }];
  const novel = ["Chapter One", "Name: John Harker", "Age: 34", "Occupation: Clerk", "[The rest of the letter is missing.]", "“Speed is everything,” he said.", "Title: The Long Road", "« Allons ! »", "Warning: wet paint."];
  assert.equal(gameProfile(book(novel)).active, false);
  assert.equal(gameProfile(book([...novel, "[You have leveled up!]", "Strength: 12", "Mana: 40/40"])).active, true);
  assert.deepEqual(gameBlocks(paras("[You have leveled up!]"), { active: false }), []);
  // Three strays in a very long novel are strays.
  const long = Array.from({ length: 9000 }, (_, i) => `He walked on for another ${i} steps and said nothing.`);
  assert.equal(gameProfile(book([...long, "Level: 3", "Level: 2", "Level: 1"])).active, false);
});

test("inline terms are set off, notes are not, and rarity shows", () => {
  const html = markGameTerms("<p>He used [Shadow Step], then the [Iron Sword (Rare)] [1] [sic].</p>");
  assert.equal((html.match(/ai-fmt-game-term/g) ?? []).length, 2);
  assert.match(html, /ai-fmt-game-is-rare">\[Iron Sword \(Rare\)\]/);
});

test("cards pass the AI-format sanitizer unchanged, so stored ones look the same", () => {
  for (const b of cards("Quest: X", "Objective: Win", "[+50 XP]", "HP: 10/20", "Mana: 5/10")) assert.equal(sanitizeHtml(b.html, "ai-format"), b.html);
});

test("sameText notices a lost digit and words run together", () => {
  assert.equal(sameText(["<p>HP: 120</p>"], "<div>HP: 12</div>"), false);
  assert.equal(sameText(["<p>one</p>", "<p>two</p>"], "<div>onetwo</div>"), false);
  assert.equal(sameText(["<p>one</p>", "<p>two</p>"], "<div>one</div><div>two</div>"), true);
});

// ── In the chapter ──────────────────────────────────────────────────────────

const src = buildSourceChapter({
  index: 0, title: "One", key: "c1",
  paras: ["Rowan waited.", "Strength: 12", "Agility: 9", "Mana: 40/40", "He nodded at the wolf."].map((t) => ({ html: `<p>${t}</p>` })),
});
const [first, str, agi, mana, last] = src.paras.map((p) => p.id);
const build = (o: object = {}) => buildChapter(src, { lexicon: EMPTY_LEXICON, game: ON, ...o });

test("a card hosts its paragraphs: anchors resolve, speech and links follow the same text", () => {
  const ch = build();
  assert.deepEqual(ch.visible, [0, 1, 4]);
  assert.deepEqual(ch.paras[1].covers, [str, agi, mana]);
  assert.equal(resolveAnchor(ch, mana), 1);
  assert.equal(ch.paras[1].speech!.text.replace(/\s+/g, " "), "Strength: 12 Agility: 9 Mana: 40/40");
  assert.equal(buildChapter(src, { lexicon: EMPTY_LEXICON }).visible.length, 5, "off means off");
  assert.notEqual(ch.variantKey, buildChapter(src, { lexicon: EMPTY_LEXICON }).variantKey);
  assert.equal(ch.variantKey, variantKeyOf(src, { lexicon: EMPTY_LEXICON, game: ON }));
});

test("cards show the same way in a reworded chapter", () => {
  const rewrite: RewriteLayer = { mode: "concise", artifactHash: "r", sourceHash: src.sourceHash, paras: { [first]: { html: "<p>He waited.</p>" }, [last]: { dropped: true } } };
  const ch = build({ rewrite });
  assert.deepEqual(ch.visible, [0, 1]);
  assert.match(ch.paras[1].html, /ai-fmt-game-status/);
});

test("a card replaces AI formatting of the same lines, not one that covers more, nor a look the reader asked for", () => {
  const layer = (p: FormatLayer["paras"]): FormatLayer => ({ artifactHash: "f", base: "source", baseHash: src.sourceHash, paras: p });
  const own = build({ format: layer({ [str]: { html: '<div class="ai-fmt-stat-block">Strength: 12 Agility: 9</div>' }, [agi]: { mergedInto: str } }) });
  assert.match(own.paras[1].html, /ai-fmt-game-status/);
  assert.deepEqual(own.paras[1].covers, [str, agi, mana]);
  const wide = build({ format: layer({ [first]: { html: "<div>Rowan waited. Strength: 12</div>" }, [str]: { mergedInto: first } }) });
  assert.deepEqual(wide.visible, [0, 2, 3, 4]);
  const chosen = build({ format: layer({ [str]: { html: '<div class="ai-fmt-window">Strength: 12</div>', pinned: true } }) });
  assert.match(chosen.paras[1].html, /ai-fmt-window/);
});

// ── The AI's part ───────────────────────────────────────────────────────────

test("format task: the AI names a game element, the reader draws it", () => {
  const chunk = paras("the system has decided you are now a tier two knight", "strength twelve, agility 9", "He nodded.").map((p) => ({ id: p.id, html: p.html }));
  const out = mapFormatReply(chunk, { "1": { game: "levelup", through: "2" }, "3": { game: "banner" } });
  assert.match((out.p0 as { html: string }).html, /^<div class="ai-fmt-game ai-fmt-game-levelup">/);
  assert.deepEqual(out.p1, { mergedInto: "p0" });
  assert.equal(out.p2, undefined, "unknown kinds are ignored");
  assert.ok(preservesText(chunk.slice(0, 2).map((p) => p.html), (out.p0 as { html: string }).html));
});

test("format task: nothing merges across a card or picture the AI was not shown", () => {
  const chunk = paras("alpha 1", "beta 2").map((p, i) => ({ id: p.id, html: p.html, ...(i === 1 ? { gap: true } : {}) }));
  assert.deepEqual(mapFormatReply(chunk, { "1": { game: "notice", through: "2" } }), {});
  assert.deepEqual(mapFormatReply(chunk, { "1": "<div>alpha 1 beta 2</div>", "2": { mergedInto: "1" } }), {});
});

test("format task: one wrong number rejects the paragraph, however long it is", () => {
  const long = Array.from({ length: 80 }, (_, i) => `word${i % 7}`).join(" ");
  assert.equal(preservesText([`<p>${long} HP 450</p>`], `<p>${long} HP 460</p>`), false);
  assert.equal(preservesText([`<p>${long} HP 450</p>`], `<div>${long} <b>HP 450</b></div>`), true);
});

test("gameParaIds lists what a rewrite must leave alone, and a big chapter is quick", () => {
  assert.deepEqual([...gameParaIds(paras("Prose.", "[You have leveled up!]"), ON)], ["p1"]);
  assert.equal(gameCard("notice", [{ id: "x", kind: "image", html: '<img src="data:image/png;base64,AA">' }]), null);
  const many = paras(...Array.from({ length: 4000 }, (_, i) => (i % 9 === 0 ? `Strength: ${i}` : i % 11 === 0 ? "[" + "a ".repeat(60) : `He walked past the [Old Gate] again, ${i} steps from home: tired, cold and hungry.`)));
  const t = Date.now();
  gameBlocks(many, ON);
  assert.ok(Date.now() - t < 1500, `took ${Date.now() - t} ms`);
});

test("the scene panel reads stats off a card and takes no names from it", () => {
  const card = gameCard("status", ["Strength: 34", "Iron Hide: 12 after Iron Hide", "Vitality: 40 (+5)"].map((t, i) => ({ id: `s${i}`, html: `<p>${t}</p>` })))!;
  const paras = [{ text: "Strength: 34\nIron Hide: 12 after Iron Hide\nVitality: 40 (+5)", html: card.html }];
  assert.deepEqual(findStats(paras).map((s) => `${s.name}=${s.value}`), ["Strength=34", "Iron Hide=12 after Iron Hide", "Vitality=40 (+5)"]);
  assert.ok(hasGameWindow(paras));
  assert.deepEqual(findNames(paras, 0, paras.length - 1, []), []);
});

test("story text after a bracket that spans paragraphs is never hidden", () => {
  assert.deepEqual(cards("[Strength: 10", "Agility: 12] He looked away."), []);
  assert.deepEqual(shape(cards("[Name: Jin", "Level: 5", "Luck: 3].")), ["status:0,1,2"]);
});

test("switching game elements off takes out the cards AI formatting drew, and nothing else", () => {
  const tally = buildSourceChapter({ index: 0, title: "One", key: "c1", paras: ["The tally glowed.", "Fire: 3", "Frost: 4", "She left."].map((t) => ({ html: `<p>${t}</p>` })) });
  const [a, b, c] = tally.paras;
  const card = gameCard("status", [b, c])!;
  const format: FormatLayer = {
    artifactHash: "f", base: "source", baseHash: tally.sourceHash,
    paras: { [a.id]: { html: `<p class="ai-fmt-aura">The tally glowed.</p>` }, [b.id]: { html: card.html }, [c.id]: { mergedInto: b.id } },
  };
  const at = (game: { active: boolean } | null) => buildChapter(tally, { format, lexicon: EMPTY_LEXICON, game });
  const on = at({ active: false });
  const off = at(null);
  assert.deepEqual(on.visible, [0, 1, 3]);
  assert.deepEqual(off.visible, [0, 1, 2, 3]);
  assert.ok(on.paras[1].html.includes("ai-fmt-game"));
  assert.ok(!off.paras.some((p) => p.html.includes("ai-fmt-game")));
  assert.ok(off.paras[0].html.includes("ai-fmt-aura"));
  assert.notEqual(on.variantKey, off.variantKey);
  assert.equal(off.variantKey, variantKeyOf(tally, { format, lexicon: EMPTY_LEXICON, game: null }));
});
