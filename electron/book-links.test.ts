/**
 * Footnotes, cross-references and external links (shared/pipeline/links.ts), end to end from an
 * EPUB: resolution, note text, rendering, safety, and that none of it changes ids or hashes.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { parseBookContent, parseBookContentV2 } from "./book-parser";
import { makeLinkedEpub } from "./book/test-fixtures";
import { buildChapter } from "./shared/pipeline/build";
import { makeLexicon, EMPTY_LEXICON } from "./shared/pipeline/lexicon";
import { injectLinks, linkByRef, noteHtml, placeLinks, resolveInternalHref, safeExternalUrl, sliceHtml, unitsOfHtml } from "./shared/pipeline/links";
import { sanitizeHtml } from "./shared/pipeline/sanitize";
import { toBookContentV2 } from "./shared/pipeline/source";
import type { BookContentV2, ParaLink } from "./shared/pipeline/types";

const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "codex-links-")), "linked.epub");
makeLinkedEpub(file);
const book = parseBookContentV2(file, "EPUB");

const chapterOf = (b: BookContentV2, title: string) => b.chapters.find((c) => c.title === title)!;
const linksOf = (b: BookContentV2, title: string) =>
  chapterOf(b, title).paras.flatMap((p) => (p.links ?? []).map((l) => ({ ...l, para: p })));
const plain = (html: string[]) => html.map((h) => h.replace(/<[^>]+>/g, "").trim());
function target(b: BookContentV2, l: ParaLink) {
  assert.ok("target" in l);
  const ch = b.chapters.find((c) => c.id === l.target.chapterId)!;
  return { ch, para: ch.paras.find((p) => p.id === l.target.paraId)! };
}

test("EPUB 2 notes: markers open the note text from the notes file", async () => {
  const b = await book;
  const links = linksOf(b, "The Keeper");
  assert.deepEqual(links.map((l) => [l.kind, l.label]), [["note", "1"], ["note", "[2]"], ["note", "3"], ["note", "*"]]);
  const notes = links.map((l) => noteHtml(target(b, l).ch, l));
  assert.deepEqual(plain(notes[0]), ["By the old clock, which ran slow."]);
  assert.match(notes[0][0], /<i>old<\/i>/);
  assert.deepEqual(plain(notes[1]), ["The log is lost."], "one <li> out of a list that is a single paragraph");
  assert.deepEqual(plain(notes[2]), ["Some say the lamp never turned."]);
  assert.deepEqual(plain(notes[3]), ["* The pier burned down later."]);
  // A marker inside a wall of text that the parser split into plain sentences still works.
  assert.ok(links[2].para.text.includes("Sentence 10"));
  // The note's own number links back, and is not itself a note.
  assert.deepEqual(linksOf(b, "Notes").map((l) => l.kind), ["back", "back"]);
  assert.equal(target(b, linksOf(b, "Notes")[0]).para.text.startsWith("The keeper lit"), true);
});

test("EPUB 3 notes, cross-references and external links", async () => {
  const b = await book;
  const links = linksOf(b, "The Chart");
  assert.deepEqual(links.map((l) => [l.kind, l.label]), [
    ["note", "1"], ["ref", "theharbourchapter"], ["ref", "wholeofit"], ["external", "thechartarchive"], ["back", "↩"],
  ], "javascript:, file:, mailto: and broken targets are dropped");
  assert.deepEqual(plain(noteHtml(target(b, links[0]).ch, links[0])), ["1. Drawn before the wall was built.", "Its maker signed it only with a gull."]);
  assert.ok(target(b, links[1]).para.text.startsWith("The storm came in from the west"));
  assert.equal(target(b, links[2]).ch.title, "The Harbour");
  assert.equal(target(b, links[2]).para.index, 0);
  assert.equal(links[3].kind === "external" && links[3].url, "https://example.com/charts?x=1&y=2");
});

test("html, paragraph ids and sourceHash don't change because of links", async () => {
  const b = await book;
  const legacy = parseBookContent(file, "EPUB");
  const without = toBookContentV2(file, { ...legacy, chapters: legacy.chapters.map((c) => ({ ...c, marks: undefined })) });
  assert.equal(without.chapters.some((c) => c.paras.some((p) => p.links)), false);
  b.chapters.forEach((c, i) => {
    assert.equal(c.sourceHash, without.chapters[i].sourceHash);
    assert.deepEqual(c.paras.map((p) => [p.id, p.html, p.text]), without.chapters[i].paras.map((p) => [p.id, p.html, p.text]));
    for (const p of c.paras) assert.doesNotMatch(p.html, /href|<a\b|data-link|javascript/i);
  });
  const raw = `<p>a<a href="x#y" id="z">b</a><img id="i" src="data:image/png;base64,AA"></p>`;
  assert.equal(sanitizeHtml(raw), `<p>a<span>b</span><img src="data:image/png;base64,AA"></p>`);
});

test("rendering: labels get data-link; text is unchanged; refs resolve", async () => {
  const b = await book;
  const src = chapterOf(b, "The Chart");
  const r = buildChapter(src, { lexicon: EMPTY_LEXICON });
  const p = r.paras.find((x) => x.html.includes("data-link"))!;
  assert.match(p.html, /<span class="book-link" data-link="1\.1" data-link-kind="ref">the harbour chapter<\/span>/);
  assert.equal(p.text, src.paras[p.sourceIndex].text);
  assert.doesNotMatch(r.paras.map((x) => x.html).join(""), /https?:|xhtml/, "no targets in the page");
  assert.equal(linkByRef(src, "1.1")?.label, "theharbourchapter");
  for (const bad of [null, "", "1", "1.99", "999.0", "__proto__.0", "1.1.1"]) assert.equal(linkByRef(src, bad), null);

  // Word replacements before the marker don't move it.
  const lex = makeLexicon([{ from: "chart", to: "very old map", scope: "both", match: "smart" }]);
  const q = buildChapter(src, { lexicon: lex }).paras[p.sourceIndex];
  assert.match(q.html, /The very old map was older than the town\.<span[^>]*><span class="book-link" data-link="1\.0" data-link-kind="note">1<\/span>/);
});

test("rendering: AI layers keep links whose label is still there", async () => {
  const b = await book;
  const src = chapterOf(b, "The Chart");
  const id = src.paras[1].id;
  const render = (html: string) => buildChapter(src, {
    lexicon: EMPTY_LEXICON,
    rewrite: { mode: "polish", artifactHash: "h", sourceHash: src.sourceHash, paras: { [id]: { html } } },
  }).paras[1].html;
  assert.match(render("<p>The chart predates the town. The storm is told in the harbour chapter.</p>"), /data-link="1\.1"[^>]*>the harbour chapter</);
  assert.doesNotMatch(render("<p>The chart predates 1 town.</p>"), /data-link/, "a bare digit elsewhere is not the marker");
  const fmt = buildChapter(src, {
    lexicon: EMPTY_LEXICON,
    format: { base: "source", baseHash: src.sourceHash, artifactHash: "f", paras: { [id]: { html: `<div class="ai-fmt-x">${src.paras[1].html}</div>` } } },
  }).paras[1].html;
  assert.equal(fmt.match(/data-link=/g)?.length, 3);
});

test("a paragraph with thousands of links renders in linear time", () => {
  const n = 20_000;
  const html = `<p>${Array.from({ length: n }, (_, i) => `<span>w${i}</span>, `).join("")}</p>`;
  let pos = 0;
  const links = Array.from({ length: n }, (_, i) => {
    const start = pos;
    const label = `w${i}`;
    pos += label.length + 1;
    return { kind: "ref" as const, start, end: start + label.length, label, target: { chapterId: "c", paraId: "p", at: 0 } } as ParaLink;
  });
  const t = performance.now();
  const placed = placeLinks(links, 0, html);
  const out = injectLinks(html, placed);
  assert.ok(performance.now() - t < 3000);
  assert.equal(out.match(/data-link="/g)!.length, n);
  assert.ok(out.includes(`data-link="0.${n - 1}" data-link-kind="ref">w${n - 1}<`));
  // several links inside one run of text, with an overlapping one ignored
  const run = injectLinks("<p>ab cd ef</p>", [
    { start: 2, end: 4, kind: "ref", ref: "0.1" }, { start: 0, end: 2, kind: "ref", ref: "0.0" }, { start: 3, end: 4, kind: "ref", ref: "0.2" },
  ]);
  assert.equal(run.replace(/<span[^>]*data-link="([^"]+)"[^>]*>/g, "[$1:").replace(/<\/span>/g, "]"), "<p>[0.0:ab] [0.1:cd] ef</p>");
});

test("safeExternalUrl: http(s) only", () => {
  assert.equal(safeExternalUrl("https://example.com/a?b=1#c"), "https://example.com/a?b=1#c");
  assert.equal(safeExternalUrl(" HTTP://Example.com "), "http://example.com/");
  for (const bad of [
    "javascript:alert(1)", "java\nscript:alert(1)", "file:///etc/passwd", "data:text/html,x", "mailto:a@b.c", "smb://x/y", "ms-msdt:/id",
    "//example.com", "https://user:pw@example.com", "https://exa mple.com", "https://", "", null, 4, {},
  ]) assert.equal(safeExternalUrl(bad), null, String(bad));
});

test("resolveInternalHref: relative paths, fragments, and nothing outside the book", () => {
  assert.deepEqual(resolveInternalHref("OEBPS/text/a.xhtml", "../notes/n%201.xhtml#f1"), { file: "OEBPS/notes/n 1.xhtml", fragment: "f1" });
  assert.deepEqual(resolveInternalHref("OEBPS/text/a.xhtml", "#x"), { file: "OEBPS/text/a.xhtml", fragment: "x" });
  assert.deepEqual(resolveInternalHref("a.xhtml", "b.xhtml"), { file: "b.xhtml", fragment: "" });
  for (const bad of ["http://x/y", "javascript:1", "//x/y", "\\\\x\\y", ""]) assert.equal(resolveInternalHref("a", bad), null);
});

test("sliceHtml keeps markup balanced", () => {
  const html = `<ol><li>one <b>two</b></li><li>three &amp; <i>four</i></li></ol>`;
  assert.equal(unitsOfHtml(html), 16);
  assert.equal(sliceHtml(html, 6, 16), "<ol><li>three &amp; <i>four</i></li></ol>");
  assert.equal(sliceHtml(html, 0, 6, [{ start: 0, end: 3 }]), "<ol><li><b>two</b></li></ol>");
});
