/**
 * Highlights and notes: storage + migration, marks in every variant, the unified list, export
 * formats and share-card layout.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openSqlJsDb } from "./db/sqljs";
import { runMigrations } from "./db/migrate";
import { bookMigrations } from "./book/schema";
import { addAnnotation, deleteAnnotation, listAnnotations, setAnchor, updateAnnotations } from "./book/anchors";
import { collectNotes, configureNotesIO, copyCard, exportNotes, saveCard, type SaveDialogOptions } from "./book/notes";
import { buildChapter } from "./shared/pipeline/build";
import { buildSourceChapter, toBookContentV2 } from "./shared/pipeline/source";
import { locateQuote } from "./shared/pipeline/annotate";
import { EMPTY_LEXICON } from "./shared/pipeline/lexicon";
import type { Annotation, BookContentV2 } from "./shared/pipeline/types";
import { compareNotes, csvCell, escapeMarkdown, filterNotes, notesToCsv, notesToJson, notesToMarkdown, safeFileName } from "./shared/notes/format";
import { fitText, stripOuterQuotes, wrapText } from "./shared/notes/card-layout";
import type { NoteItem } from "./shared/notes/types";

const BOOK = "/books/tide.epub";
const content = (): BookContentV2 => toBookContentV2(BOOK, {
  isImageBook: false, toc: [],
  chapters: [
    { title: "One", paragraphs: [], htmlParagraphs: ["<p>The tide came in. The tide went out.</p>", "<p>Mira counted the lamps along the quay.</p>"] },
    { title: "Two", paragraphs: [], htmlParagraphs: ["<p>Morning was grey and very still.</p>"] },
  ],
});

async function setup() {
  const db = await openSqlJsDb();
  db.exec(`
    CREATE TABLE items (id INTEGER PRIMARY KEY, title TEXT, author TEXT, filePath TEXT);
    CREATE TABLE quotes (id INTEGER PRIMARY KEY, filePath TEXT, chapterIndex INTEGER, paragraphIndex INTEGER, text TEXT, chapterTitle TEXT DEFAULT '',
      bookTitle TEXT DEFAULT '', speaker TEXT DEFAULT '', kind TEXT DEFAULT 'quote', note TEXT DEFAULT '', aiEnhanced INTEGER DEFAULT 0, createdAt TEXT);
    CREATE TABLE bookmarks (id INTEGER PRIMARY KEY, filePath TEXT, chapterIndex INTEGER, paragraphIndex INTEGER, label TEXT, createdAt TEXT);
    INSERT INTO items (title, author, filePath) VALUES ('The Tide', 'A. Writer', '${BOOK}');
  `);
  return db;
}

test("migration 3 keeps every existing comment and quote anchor, and old highlights get the default colour", async () => {
  const db = await setup();
  runMigrations(db, [{ area: "book", migrations: bookMigrations.slice(0, 2) }], () => {});
  db.run("INSERT INTO annotations (file_path, chapter_id, para_id, kind, author, text, quote, created_at) VALUES (?, 'c', 'p', 'comment', 'user', 'mine', 'q', 5)", [BOOK]);
  db.run("INSERT INTO annotations (file_path, chapter_id, para_id, kind, author, text, quote, created_at) VALUES (?, 'c', 'p', 'highlight', 'user', '', 'old', 6)", [BOOK]);
  db.run("INSERT INTO para_anchors (kind, ref_id, file_path, chapter_id, para_id, quote) VALUES ('quote', '1', ?, 'c', 'p', 'x')", [BOOK]);
  const report = runMigrations(db, [{ area: "book", migrations: bookMigrations }], () => {});
  assert.equal(report.errors.length, 0);
  assert.deepEqual(listAnnotations(db, BOOK), [
    { id: 1, filePath: BOOK, chapterId: "c", paraId: "p", kind: "comment", author: "user", text: "mine", quote: "q", createdAt: 5 },
    { id: 2, filePath: BOOK, chapterId: "c", paraId: "p", kind: "highlight", author: "user", text: "", quote: "old", createdAt: 6, color: "yellow" },
  ]);
  assert.equal(db.all("SELECT * FROM para_anchors").length, 1);
});

test("highlights: add, recolour, note, delete, undo; bad input is refused", async () => {
  const db = await setup();
  runMigrations(db, [{ area: "book", migrations: bookMigrations }], () => {});
  const base = { filePath: BOOK, chapterId: "c", paraId: "p", kind: "highlight" as const };
  const h = addAnnotation(db, { ...base, quote: "The tide", color: "green", startOffset: 18, groupId: "g" }, 100);
  assert.deepEqual([h.color, h.startOffset, h.groupId, h.text], ["green", 18, "g", ""]);
  assert.equal(updateAnnotations(db, [h.id], { color: "pink" })[0].color, "pink");
  assert.deepEqual([updateAnnotations(db, [h.id], { text: "why?" })[0]].map((r) => [r.color, r.text]), [["pink", "why?"]]);
  const c = addAnnotation(db, { ...base, kind: "comment", text: "hm" }, 101);
  assert.equal(updateAnnotations(db, [c.id], { color: "blue", text: "hmm" })[0].color, undefined, "comments have no colour");
  assert.throws(() => updateAnnotations(db, [c.id], { text: "  " }), /needs text/);
  assert.throws(() => updateAnnotations(db, [h.id], { color: "red" as never }), /colour/);
  assert.throws(() => addAnnotation(db, { ...base, quote: " " }), /needs the highlighted text/);
  deleteAnnotation(db, h.id);
  const back = addAnnotation(db, { ...base, quote: "The tide", color: "pink", text: "why?", createdAt: 100 }, 900);
  assert.equal(back.createdAt, 100, "undo keeps the original time");
  const long = "word ".repeat(2000).trim();
  assert.equal(addAnnotation(db, { ...base, quote: long }).quote, long, "a whole long paragraph is kept");
});

const paraHtml = (o: Partial<Parameters<typeof buildChapter>[1]>, a: Partial<Annotation>, srcParas = ["<p>The tide came in. The tide went out.</p>", "<p>Mira counted the lamps along the quay.</p>"]) => {
  const src = buildSourceChapter({ index: 0, title: "", paras: srcParas.map((html) => ({ html })) });
  const mark = { kind: "highlight", paraId: src.paras[0].id, quote: "The tide", id: "h1", tone: "blue", ...a } as Annotation;
  const ids = src.paras.map((p) => p.id);
  return { src, ids, build: (opts: Partial<Parameters<typeof buildChapter>[1]>) => buildChapter(src, { lexicon: EMPTY_LEXICON, annotations: [mark], ...o, ...opts }) };
};

test("a repeated phrase is marked where it was selected, not at its first occurrence", () => {
  assert.deepEqual(locateQuote("a b a b a", "a"), { start: 0, end: 1 });
  assert.deepEqual(locateQuote("a b a b a", "a", 5), { start: 4, end: 5 });
  assert.deepEqual(locateQuote("a b a b a", "a", 99), { start: 8, end: 9 });
  const html = paraHtml({}, { near: 18, noted: true } as Partial<Annotation>).build({}).paras[0].html;
  assert.equal(html, `<p>The tide came in. <mark class="codex-hl codex-hl-own codex-hl-blue codex-hl-noted" data-hl-id="h1">The tide</mark> went out.</p>`);
});

test("a highlight shows in rewritten, formatted and merged text, and never on a paragraph the reader didn't pick", () => {
  const t = paraHtml({}, { near: 18 } as Partial<Annotation>);
  const [a, b] = t.ids;
  const rewrite = (paras: Record<string, unknown>) => ({ artifactHash: "r", variant: "concise", sourceHash: t.src.sourceHash, paras }) as never;
  // Words kept: exact. Words replaced: the paragraph is outlined. Paragraph dropped: no mark at all.
  assert.match(t.build({ rewrite: rewrite({ [a]: { html: "<p>Then the tide went out.</p>" } }) }).paras[0].html, /codex-hl-blue" data-hl-id="h1">the tide<\/mark>/);
  assert.match(t.build({ rewrite: rewrite({ [a]: { html: "<p>Water rose and fell.</p>" } }) }).paras[0].html, /codex-hl-approx" data-hl-id="h1">Water rose and fell\.<\/mark>/);
  const dropped = t.build({ rewrite: rewrite({ [a]: { dropped: true }, [b]: { html: "<p>The tide, and Mira.</p>" } }) });
  assert.doesNotMatch(dropped.paras.map((p) => p.html).join(""), /data-hl-id/);
  // Formatting merged the paragraph into the one before it.
  const m = paraHtml({}, { quote: "the lamps", paraId: b } as Partial<Annotation>);
  const format = { artifactHash: "f", base: "source" as const, baseHash: m.src.sourceHash, paras: { [a]: { html: "<p>The tide came in. Mira counted <b>the</b> lamps along the quay.</p>" }, [b]: { mergedInto: a } } };
  assert.match(m.build({ format }).paras[0].html, /<b><mark [^>]+>the<\/mark><\/b><mark [^>]+> lamps<\/mark>/);
});

async function seeded() {
  const db = await setup();
  runMigrations(db, [{ area: "book", migrations: bookMigrations }], () => {});
  const book = content();
  const [c1, c2] = book.chapters;
  const ref = (c: typeof c1, i: number) => ({ filePath: BOOK, chapterId: c.id, paraId: c.paras[i].id });
  addAnnotation(db, { ...ref(c2, 0), kind: "comment", text: "calm before…", quote: "Morning" }, 40); // no position stored
  addAnnotation(db, { ...ref(c1, 1), kind: "highlight", quote: "Mira counted", color: "green", groupId: "g" }, 30, { chapterIndex: 0, paraIndex: 1, chapterTitle: "One" });
  addAnnotation(db, { ...ref(c1, 0), kind: "highlight", quote: "The tide went out.", color: "green", startOffset: 18, groupId: "g", text: "both" }, 30, { chapterIndex: 0, paraIndex: 0, chapterTitle: "One" });
  db.run("INSERT INTO quotes (id, filePath, chapterIndex, paragraphIndex, text, speaker, createdAt) VALUES (7, ?, 0, 0, 'The tide came in.', 'narrator', '2026-01-02 03:04:05')", [BOOK]);
  setAnchor(db, { kind: "quote", refId: "7", ...ref(c1, 0), quote: "The tide came in." });
  db.run("INSERT INTO bookmarks (id, filePath, chapterIndex, paragraphIndex, label, createdAt) VALUES (2, ?, 1, 0, 'Two', '2026-01-02 03:04:05')", [BOOK]);
  let parses = 0;
  return { db, deps: { db, getBook: async () => { parses++; return book; } }, parses: () => parses };
}

test("collectNotes: one list in reading order; a multi-paragraph highlight is one entry; old comments get placed once", async () => {
  const { db, deps, parses } = await seeded();
  const items = await collectNotes(deps, BOOK);
  assert.deepEqual(items.map((n) => [n.key, n.chapterIndex, n.paraIndex, n.offset]), [
    ["quote:7", 0, 0, 0], ["highlight:3", 0, 0, 18], ["bookmark:2", 1, 0, 0], ["note:1", 1, 0, 0],
  ]);
  const h = items[1];
  assert.deepEqual([h.ids, h.marks, h.text, h.note, h.color], [[3, 2], ["h3", "h2"], "The tide went out.\n\nMira counted", "both", "green"]);
  assert.equal(h.ref?.mark, "h3");
  assert.equal(items[0].speaker, undefined, "the narrator is not a speaker");
  assert.equal(items[0].createdAt, Date.UTC(2026, 0, 2, 3, 4, 5));
  assert.equal(items[2].text, "Morning was grey and very still.");
  assert.deepEqual([items[0].bookTitle, items[0].author], ["The Tide", "A. Writer"]);

  const before = parses();
  const all = await collectNotes(deps);
  assert.equal(parses(), before, "the whole library needs no parse once rows are placed");
  assert.deepEqual(all.map((n) => n.key), items.map((n) => n.key));
  // A missing file never loses notes.
  const gone = await collectNotes({ db, getBook: async () => { throw new Error("ENOENT"); } }, BOOK);
  assert.equal(gone.length, 4);
});

const note = (o: Partial<NoteItem>): NoteItem => ({
  key: "highlight:1", kind: "highlight", ids: [1], filePath: BOOK, bookTitle: "The Tide", author: "A. Writer", chapterIndex: 0, chapterTitle: "One",
  paraIndex: 0, offset: 0, ref: { filePath: BOOK, chapterId: "c", paraId: "p" }, marks: [], text: "", note: "", createdAt: Date.UTC(2026, 0, 2), ...o,
});

test("filters: kind, colour and words (accents and curly quotes ignored)", () => {
  const list = [
    note({ key: "a", text: "Don’t go to the café", color: "blue" }), note({ key: "b", text: "x", note: "mine", color: "pink" }),
    note({ key: "c", kind: "note", note: "hm" }), note({ key: "d", kind: "bookmark" }),
  ];
  const keys = (f: Partial<Parameters<typeof filterNotes>[1]>) => filterNotes(list, { kind: "all", color: null, query: "", ...f }).map((n) => n.key).join("");
  assert.equal(keys({}), "abcd");
  assert.equal(keys({ kind: "highlight" }), "ab");
  assert.equal(keys({ kind: "note" }), "bc", "highlights with a note count as notes");
  assert.equal(keys({ color: "blue" }), "a");
  assert.equal(keys({ query: "cafe DON'T" }), "a");
  assert.equal(keys({ query: "cafe nope" }), "");
});

test("CSV: quoting, line breaks, and no cell a spreadsheet would run", () => {
  assert.equal(csvCell('He said "no", then left'), '"He said ""no"", then left"');
  for (const bad of ["=1+1", "+1", "-2+3", "@SUM(A1)", "\t=1", "\r=1", "  =cmd|' /C calc'!A0", "＝1", "\ufeff=1"]) {
    assert.ok(csvCell(bad).startsWith(`"'`), JSON.stringify(bad));
  }
  for (const ok of ["a=b", "— dash", "“quoted”", "3 - 2"]) assert.ok(!csvCell(ok).startsWith(`"'`), ok);
  const csv = notesToCsv([note({ text: 'one\n"two"', note: '=HYPERLINK("http://x")', color: "green" })]);
  const [head, row] = [csv.slice(0, csv.indexOf("\r\n")), csv.slice(csv.indexOf("\r\n") + 2)];
  assert.equal(head.split(",").length, 10);
  assert.equal(row, `"The Tide","A. Writer",1,"One","Highlight","Green","one\n""two""","'=HYPERLINK(""http://x"")","","2026-01-02T00:00:00.000Z"\r\n`);
});

test("Markdown: headings, quote blocks and escaped markup", () => {
  assert.equal(escapeMarkdown("*a* _b_ [c](d) <i> 1. x"), "\\*a\\* \\_b\\_ \\[c\\](d) \\<i\\> 1. x");
  assert.equal(escapeMarkdown("# no\n- no\n1. no\nA - b"), "\\# no\n\\- no\n1\\. no\nA - b");
  const md = notesToMarkdown([
    note({ key: "b", kind: "bookmark", chapterIndex: 1, chapterTitle: "Two", text: "Morning" }),
    note({ text: "first\n\nsecond", note: "why *here*?", color: "blue" }),
  ]);
  assert.equal(md, [
    "# The Tide", "by A. Writer", "## One", "> first\n>\n> second", "*Blue highlight · 2026-01-02*", "**Note:** why \\*here\\*?",
    "## Two", "**Bookmark:** Morning",
  ].join("\n\n") + "\n");
  const two = notesToMarkdown([note({ text: "a" }), note({ text: "b", filePath: "/other", bookTitle: "Ash" })]);
  assert.match(two, /^# Reading notes\n\n## Ash\n\n[\s\S]+## The Tide\n\n[\s\S]+### One/);
  assert.equal(notesToMarkdown([]), "");
});

test("JSON: parses back, grouped by book, and never contains a local path", () => {
  const raw = notesToJson([note({ text: "a", color: "blue" })], Date.UTC(2026, 0, 3));
  assert.ok(!raw.includes("/books/"));
  const data = JSON.parse(raw);
  assert.equal(data.books[0].notes[0].passage, "a");
  assert.equal(data.books[0].notes[0].color, "blue");
  assert.equal(data.exportedAt, "2026-01-03T00:00:00.000Z");
});

test("export writes only where the dialog says; cancel writes nothing", async () => {
  const { deps } = await seeded();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-notes-"));
  const asked: SaveDialogOptions[] = [];
  let answer: string | null = path.join(dir, "mine");
  let copied = 0;
  configureNotesIO({ pickSavePath: async (_id, o) => { asked.push(o); return answer; }, copyImage: () => void copied++ });
  try {
    const r = await exportNotes(deps, 1, { filePath: BOOK, format: "csv" });
    assert.deepEqual(r, { saved: true, path: path.join(dir, "mine.csv"), count: 4 });
    assert.equal(asked[0].defaultPath, "The Tide – notes.csv");
    assert.ok(fs.readFileSync(r.path!, "utf8").startsWith('\ufeff"Book"'));
    answer = null;
    assert.deepEqual(await exportNotes(deps, 1, { format: "json" }), { saved: false, count: 4 });
    assert.deepEqual(fs.readdirSync(dir), ["mine.csv"]);
    await assert.rejects(exportNotes(deps, 1, { format: "exe" as never }), /format/);

    // A bare name whose full name is taken: ask again, about the file that would be replaced.
    const answers = [path.join(dir, "mine"), path.join(dir, "other")];
    asked.length = 0;
    configureNotesIO({ pickSavePath: async (_id, o) => { asked.push(o); return answers.shift() ?? null; }, copyImage: () => void copied++ });
    const kept = fs.readFileSync(path.join(dir, "mine.csv"), "utf8");
    assert.equal((await exportNotes(deps, 1, { format: "csv" })).path, path.join(dir, "other.csv"));
    assert.equal(asked[1].defaultPath, path.join(dir, "mine.csv"));
    assert.equal(fs.readFileSync(path.join(dir, "mine.csv"), "utf8"), kept);
    configureNotesIO({ pickSavePath: async (_id, o) => { asked.push(o); return answer; }, copyImage: () => void copied++ });

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1]);
    answer = path.join(dir, "card.png");
    assert.equal((await saveCard(1, png, "../../etc/x")).path, answer);
    assert.equal(asked[2].defaultPath, "etc x.png", "a suggested name can't carry a path");
    copyCard(png);
    assert.equal(copied, 1);
    await assert.rejects(saveCard(1, new Uint8Array([1, 2, 3]), "x"), /PNG/);
  } finally {
    configureNotesIO(null);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("file names are valid everywhere; order is stable", () => {
  assert.equal(safeFileName('A/B: "C"?'), "A B C");
  assert.equal(safeFileName("..."), "Untitled");
  assert.equal(safeFileName("CON"), "CON_");
  assert.ok(compareNotes(note({ offset: 1 }), note({ offset: 2 })) < 0);
});

test("share card text wraps inside its box and shrinks, then cuts with an ellipsis", () => {
  const measure = (size: number) => (s: string) => s.length * size;
  assert.deepEqual(wrapText("aa bb cc\ndd", 5, measure(1)), ["aa bb", "cc", "dd"]);
  assert.deepEqual(wrapText("abcdefgh i", 3, measure(1)), ["abc", "def", "gh", "i"]);
  const o = { width: 20, height: 20, sizes: [4, 2], lineHeight: 1, measureAt: measure };
  assert.deepEqual(fitText("one two", o), { size: 4, lines: ["one", "two"], truncated: false });
  const cut = fitText("word ".repeat(80), o);
  assert.equal(cut.truncated, true);
  assert.ok(cut.lines.length <= 10 && cut.lines[cut.lines.length - 1].endsWith("…"));
  assert.ok(cut.lines.every((l) => l.length * 2 <= 20));
  assert.equal(stripOuterQuotes("“Stay.”"), "Stay.");
  assert.equal(stripOuterQuotes("“Stay,” said Mira. “Please.”"), "“Stay,” said Mira. “Please.”");
});
