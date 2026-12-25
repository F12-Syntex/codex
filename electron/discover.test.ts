import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import AdmZip from "adm-zip";
import * as cheerio from "cheerio";
import type { InstallerDownloadRow } from "./database";
import { chapterHtml, sameTitle } from "./discover/chapter-text";
import { DownloadManager, type DownloadStore } from "./discover/downloads";
import { coverKind, freePath, safeFileName, writeEpub } from "./discover/epub";
import { PartStore } from "./discover/parts";
import { PoliteFetcher, type FetchFn } from "./discover/polite-fetch";
import { chapterTitle, siteById } from "./discover/sites";
import { SiteError, type DownloadProgressEvent, type NovelInfo } from "./discover/types";
import { forgetEmptyChapters } from "./discover/rewrite";
import { parseBookContentV2 } from "./book-parser";
import { BookContentCache } from "./book/content-cache";
import { runMigrations } from "./db/migrate";
import { openSqlJsDb } from "./db/sqljs";
import { heatMigrations } from "./heat/schema";
import { HeatStore } from "./heat/store";
import { knowledgeMigrations } from "./knowledge/schema";
import { extractMetadata } from "./metadata";

// The pages below have the shape of the real ones and made-up words.
const NF = "https://novelfull.com";
const NH = "https://www.novelhall.com";
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "codex-discover-"));
const kind = (k: string) => (e: unknown) => e instanceof SiteError && e.kind === k;
const pages = (map: Record<string, string>) => {
  const asked: string[] = [];
  return { asked, get: async (url: string) => {
    asked.push(url);
    if (!(url in map)) throw new SiteError("gone", "gone");
    return map[url];
  } };
};

// ── NovelFull ──

const nfRow = (slug: string, title: string, author: string) => `<div class="row"><div class="col-xs-3"><div><img src="/uploads/webp/novel/${slug}.webp" class="cover"></div></div>
  <div class="col-xs-7"><div><h3 class="truyen-title"><span class="glyphicon"></span><a href="/${slug}.html" title="${title}">${title}</a></h3><span class="author"><span class="glyphicon"></span> ${author} </span></div></div>
  <div class="col-xs-2 text-info"><div><a href="/${slug}/chapter-9.html"><span class="chapter-text">Chapter 9</span></a></div></div></div>`;
const nfSearch = (rows: string, nav = "") => `<div id="list-page"><div class="col-truyen-main"><div class="list list-truyen"><div class="title-list"><h2>Search</h2></div>${rows}</div>${nav}</div>
  <div class="col-truyen-side"><div class="list list-truyen list-cat"><div class="row"><a href="/genre/Action">Action</a></div></div></div></div>`;

test("discover: NovelFull search reads results, authors, covers and pages", async () => {
  const url = `${NF}/search?keyword=iron%20%26%20rain`;
  const { get, asked } = pages({
    [url]: nfSearch(nfRow("iron-rain", "Iron Rain", "A. Writer") + nfRow("iron-sun", "Iron Sun", ""), `<ul class="pagination"><li><a href="/search?keyword=x&amp;page=2">2</a></li><li class="last"><a href="/search?keyword=x&amp;page=5">Last</a></li></ul>`),
    [`${url}&page=5`]: nfSearch(nfRow("iron-end", "Iron End", "B")),
  });
  const r = await siteById("novelfull").search("iron & rain", 1, get);
  assert.deepEqual(r.results[0], { title: "Iron Rain", url: `${NF}/iron-rain.html`, slug: "iron-rain.html", thumbnail: `${NF}/uploads/webp/novel/iron-rain.webp`, author: "A. Writer" });
  assert.equal(r.results.length, 2, "the genre list beside the results isn't one");
  assert.equal(r.totalPages, 5);
  assert.equal((await siteById("novelfull").search("iron & rain", 5, get)).totalPages, 5);
  assert.deepEqual(asked, [url, `${url}&page=5`]);
});

test("discover: nothing found is an answer, an unknown page is an error", async () => {
  const none = nfSearch(`<p class="text-center">No results</p>`);
  assert.deepEqual(await siteById("novelfull").search("zz", 1, async () => none), { results: [], page: 1, totalPages: 1 });
  assert.deepEqual(await siteById("novelhall").search("zz", 1, async () => `<div class="novel-card-grid"><div>No matching novels</div></div><h2>Popular</h2><div class="novel-card-grid"><article class="novel-card"><h2 class="novel-card-title"><a href="/Other-1/">Other</a></h2></article></div>`), { results: [], page: 1, totalPages: 1 });
  for (const id of ["novelfull", "novelhall"]) {
    await assert.rejects(siteById(id).search("zz", 1, async () => "<h1>New look</h1>"), kind("changed"));
    await assert.rejects(siteById(id).novel(siteById(id).url, async () => "<h1>New look</h1>"), kind("changed"));
  }
});

const nfNovel = (chapters: string, nav = "") => `<div class="books"><div class="desc"><h3 class="title">Iron Rain</h3></div><div class="book"><img src="/uploads/iron.webp"></div></div>
  <div class="info"><div><h3>Author:</h3><a href="/author/a">A. Writer</a>, <a href="/author/b">甲乙</a></div><div><h3>Alternative names:</h3>N/A</div><div><h3>Genre:</h3><a href="/genre/Action">Action</a>, <a href="/genre/Drama">Drama</a></div><div><h3>Status:</h3><a href="/status/Completed">Completed</a></div></div>
  <div id="rating" data-novel-id="56"></div><div class="small"><em>Rating: <strong><span>8.6</span></strong>/<span>10</span> from <strong><span>379</span></strong></em></div>
  <div class="desc-text"><p>First part.</p><p>Second part.</p></div><ul class="l-chapters"><li><a href="/iron-rain/chapter-9.html">Chapter 9</a></li></ul>
  <div id="list-chapter"><ul class="list-chapter">${chapters}</ul>${nav}</div>`;
const nfLinks = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `<li><a href="/iron-rain/chapter-${from + i}.html"><span class="chapter-text">Chapter ${from + i}: Rain</span></a></li>`).join("");
const nfNav = `<ul class="pagination"><li><a href="/iron-rain.html?page=2">2</a></li><li><a href="/iron-rain.html?page=3">Last</a></li></ul>`;
const nfMenu = (n: number) => `<select>${Array.from({ length: n }, (_, i) => `<option value="/iron-rain/chapter-${i + 1}.html">Chapter ${i + 1}: Rain</option>`).join("")}</select>`;
const novelUrl = `${NF}/iron-rain.html`;

test("discover: NovelFull details, and the whole chapter list from its menu in one more request", async () => {
  const { get, asked } = pages({ [novelUrl]: nfNovel(nfLinks(1, 50), nfNav), [`${NF}/ajax-chapter-option?novelId=56`]: nfMenu(120) });
  const n = await siteById("novelfull").novel(novelUrl, get);
  assert.equal(asked.length, 2);
  assert.equal(n.totalChapters, 120);
  assert.deepEqual(n.chapters[119], { title: "Chapter 120: Rain", url: `${NF}/iron-rain/chapter-120.html` });
  assert.deepEqual({ ...n, chapters: [] }, {
    url: novelUrl, title: "Iron Rain", author: "A. Writer, 甲乙", genres: ["Action", "Drama"], status: "Completed", rating: "8.6 out of 10",
    description: "First part.\n\nSecond part.", thumbnail: `${NF}/uploads/iron.webp`, totalChapters: 120, chapters: [],
  });
});

test("discover: NovelFull falls back to paging, in order, and never skips a page that failed", async () => {
  const all = { [novelUrl]: nfNovel(nfLinks(1, 50), nfNav), [`${novelUrl}?page=2`]: nfNovel(nfLinks(51, 100)), [`${novelUrl}?page=3`]: nfNovel(nfLinks(101, 120)) };
  const n = await siteById("novelfull").novel(novelUrl, pages(all).get);
  assert.deepEqual(n.chapters.map((c) => Number(/(\d+)\.html/.exec(c.url)![1])), Array.from({ length: 120 }, (_, i) => i + 1));
  // A short menu isn't trusted either.
  assert.equal((await siteById("novelfull").novel(novelUrl, pages({ ...all, [`${NF}/ajax-chapter-option?novelId=56`]: nfMenu(60) }).get)).totalChapters, 120);
  const { [`${novelUrl}?page=2`]: _gone, ...holed } = all;
  await assert.rejects(siteById("novelfull").novel(novelUrl, pages(holed).get));
});

// ── NovelHall ──

test("discover: NovelHall search and details, with chapters from every range", async () => {
  const card = `<article class="novel-card"><a class="novel-card-cover" href="/Iron-7/"><img src="/upload/iron.jpg"></a><h2 class="novel-card-title"><a href="/Iron-7/" title="Iron Rain">Iron R...</a></h2>
    <span class="novel-card-author"><i></i> A. Writer</span><div class="novel-card-latest"><a href="/Iron-7/9.html">Chapter 9</a></div></article>`;
  const s = pages({ [`${NH}/search?q=iron%20rain`]: `<div class="novel-card-grid">${card}</div>` });
  assert.deepEqual(await siteById("novelhall").search("iron rain", 3, s.get), {
    results: [{ title: "Iron Rain", url: `${NH}/Iron-7/`, slug: "Iron-7", thumbnail: `${NH}/upload/iron.jpg`, author: "A. Writer" }], page: 1, totalPages: 1,
  });

  const list = (from: number, to: number) => `<div class="book-catalog"><ul><li><a href="/Iron-7/999.html">Newest</a></li></ul></div><div id="morelist"><div id="catalog-ranges"><a href="/Iron-7/">1</a><a href="/Iron-7/chapters/2/">2</a><a href="/Iron-7/chapters/3/">3</a></div>
    <ul id="chapter-list-ul">${Array.from({ length: to - from + 1 }, (_, i) => `<li><a href="/Iron-7/${from + i}.html">Chapter ${from + i}</a></li>`).join("")}</ul></div>`;
  const head = `<div class="book-img"><img src="/upload/iron.jpg"></div><div class="book-info"><h1>Iron Rain</h1><div class="total booktag"><a class="red">Fantasy</a><span class="blue">Author：Unknown</span><span class="blue">Status：Active</span></div>
    <div class="intro"><span class="js-open-wrap">Short... <button>more</button></span><span class="js-close-wrap"><p>Long one.</p><button>back</button></span></div></div>`;
  const n = await siteById("novelhall").novel(`${NH}/Iron-7/`, pages({ [`${NH}/Iron-7/`]: head + list(1, 500), [`${NH}/Iron-7/chapters/2/`]: list(501, 1000), [`${NH}/Iron-7/chapters/3/`]: list(1001, 1010) }).get);
  assert.equal(n.totalChapters, 1010);
  assert.equal(n.chapters[1009].url, `${NH}/Iron-7/1010.html`);
  assert.deepEqual([n.author, n.status, n.description, n.genres, n.thumbnail], ["", "Ongoing", "Long one.", ["Fantasy"], `${NH}/upload/iron.jpg`]);
});

test("discover: addresses stay on the site; the old NovelFull ones move to the new", () => {
  const nf = siteById("novelfull");
  assert.equal(nf.address("https://novelfull.net/iron-rain/chapter-1.html"), `${NF}/iron-rain/chapter-1.html`);
  for (const bad of ["https://evil.example/novelfull.com", "file:///c:/x", "not a url"]) assert.equal(nf.address(bad), null);
  assert.throws(() => siteById("other"));
});

// ── Text ──

const text = (html: string, title = "Chapter 3: The Gate") => chapterHtml(cheerio.load(`<div id="c">${html}</div>`), "#c", title);

test("discover: chapter text loses ads, site lines and the repeated title, and keeps the rest", () => {
  const nf = `<div align="center"><iframe src="//ad"></iframe></div><h3>Chapter 3 – The Gate</h3><p>MGA: Chapter 3 – The Gate</p><p>“Go,” <i>she <b>said</b></i>. 1 < 2 &amp; 3&nbsp;4</p><p></p>
    <p class="threads">Threads stay.</p><p style="display:none">Stolen!</p><div class="ads-top">Buy</div><script>x()</script><hr><p>Next chapter of my life</p>
    <div align="left"> If you find any errors ( Ads popup, broken links, etc.. ), Please let us know &lt; report chapter &gt; so we can fix it as soon as possible. </div>`;
  assert.equal(text(nf), [
    "<p>“Go,” <em>she </em><em><strong>said</strong></em>. 1 &lt; 2 &amp; 3 4</p>", "<p>Threads stay.</p>", "<p>* * *</p>", "<p>Next chapter of my life</p>",
  ].join("\n"));
  const nh = ` Previous Chapter<br><br>MGA: Chapter 3 – The Gate<br><br>Night.<br><br>He left.Find authorized novels in Webnovel，faster updates, better experience，Please click www.novelhall.comfor visiting.<br>\u200b<br>Visit www.novelhall.com<br>Previous ChapterNext Chapter`;
  assert.equal(text(nh), "<p>Night.</p>\n<p>He left.</p>");
  assert.equal(text("<table><tr><td>Strength</td><td>12</td></tr></table>"), "<p>Strength 12</p>");
  assert.equal(text("<p>One.</p><p>---</p><p>« Previous Chapter | Next Chapter »</p>"), "<p>One.</p>\n<p>---</p>", "a scene break isn't a site line");
  assert.equal(text("<p>One.</p><p>Previous ChapterNext Chapte</p>"), "<p>One.</p>");
  assert.equal(text("<p> </p><script>1</script>"), "");
  assert.equal(chapterHtml(cheerio.load("<p>x</p>"), "#c", ""), "");
});

test("discover: titles", () => {
  assert.equal(chapterTitle(" Chapter 12  Chapter 12: Rain "), "Chapter 12: Rain");
  assert.equal(chapterTitle("Chapter 1 Chapter 12"), "Chapter 1 Chapter 12");
  assert.ok(sameTitle("Chapter 2: Daily Quest", "Chapter 2 Daily quest"));
  assert.ok(sameTitle("Chapter 40 - Day 11", "40 - Day 11"));
  assert.ok(!sameTitle("Chapter 2", "Chapter 20"));
  assert.ok(!sameTitle("...", "!"));
});

// ── Requests ──

const answer = (status: number, body = "", headers: Record<string, string> = {}) => new Response(status === 204 ? null : body, { status, headers });
function clock(replies: (() => Response | Promise<Response>)[]) {
  let t = 0;
  const starts: number[] = [];
  const agents: string[] = [];
  const fetch: FetchFn = async (_u, init) => {
    starts.push(t);
    agents.push(init.headers["User-Agent"]);
    return (replies.length > 1 ? replies.shift()! : replies[0])();
  };
  return { starts, agents, fetcher: new PoliteFetcher({ fetch, userAgent: "Codex/1", gapMs: 400, now: () => t, sleep: async (ms) => { t += ms; } }) };
}

test("discover: requests are spaced, retried with longer waits, and obey Retry-After", async () => {
  const spaced = clock([() => answer(200, "ok")]);
  for (let i = 0; i < 3; i++) assert.equal(await spaced.fetcher.page("https://a.b/x", "A"), "ok");
  assert.deepEqual(spaced.starts, [0, 400, 800]);
  assert.deepEqual([...new Set(spaced.agents)], ["Codex/1"]);

  const slow = clock([() => { throw new Error("net::ERR_INTERNET_DISCONNECTED"); }, () => answer(503), () => answer(429, "", { "retry-after": "20" }), () => answer(200, "ok")]);
  assert.equal(await slow.fetcher.page("https://a.b/x", "A", [1000, 2000, 4000]), "ok");
  assert.deepEqual(slow.starts, [0, 1000, 3000, 23_000]);

  const never = clock([() => answer(500)]);
  await assert.rejects(never.fetcher.page("https://a.b/x", "A", [1, 1]), kind("busy"));
  assert.equal(never.starts.length, 3);
});

test("discover: a bot check or a missing page is asked for once", async () => {
  for (const [reply, k] of [[answer(403, "", { "cf-mitigated": "challenge" }), "blocked"], [answer(503, "", { "cf-mitigated": "challenge" }), "blocked"], [answer(404), "gone"]] as const) {
    const c = clock([() => reply]);
    await assert.rejects(c.fetcher.page("https://a.b/x", "A", [1, 1]), kind(k));
    assert.equal(c.starts.length, 1);
  }
});

// ── Books and downloads ──

const WEBP = Buffer.concat([Buffer.from("RIFF\x10\0\0\0WEBPVP8 ", "latin1"), Buffer.alloc(16)]);

test("discover: file names suit Windows and never write over another book", () => {
  assert.equal(safeFileName('A: "B"/C?...'), "A_ _B__C_");
  assert.equal(safeFileName("CON"), "Novel CON");
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "Iron.epub"), "old");
  assert.equal(path.basename(freePath(dir, "Iron")), "Iron (2).epub");
});

test("discover: a WebP cover is named for what it is, and read back", async () => {
  assert.equal(coverKind(Buffer.from("<html>not found</html>")), null);
  const file = path.join(tmp(), "x.epub");
  assert.ok(await writeEpub(file, { title: "Tom & \"Ann\"", author: "O'Neil", url: "https://a.b/x", cover: WEBP, chapters: [{ title: "1 < 2", html: "<p>Hi</p>" }] }));
  const zip = new AdmZip(file);
  assert.equal(zip.getEntries()[0].entryName, "mimetype");
  assert.match(zip.readAsText("OEBPS/content.opf"), /href="cover\.webp" media-type="image\/webp"/);
  assert.match(zip.readAsText("OEBPS/ch1.xhtml"), /<h1>1 &lt; 2<\/h1>\n<p>Hi<\/p>/);
  const meta = extractMetadata(file);
  assert.deepEqual([meta.title, meta.author], ['Tom & "Ann"', "O'Neil"]);
  assert.match(meta.cover, /^data:image\/webp;base64,/);
  assert.ok(!(await writeEpub(`${file}2`, { title: "x", author: "", url: "u", cover: null, chapters: [] }, () => true)));
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ["x.epub"], "a stopped one leaves nothing behind");
});

function memoryStore() {
  const rows = new Map<number, InstallerDownloadRow>();
  const store: DownloadStore = {
    add: (d) => {
      const id = rows.size + 1;
      rows.set(id, { id, source_id: d.sourceId, novel_title: d.novelTitle, novel_author: d.novelAuthor, novel_url: d.novelUrl, thumbnail: d.thumbnail, chapters_json: d.chaptersJson, total_chapters: d.totalChapters, current_chapter: 0, status: "queued", error: null, epub_path: null, started_at: null, completed_at: null, created_at: "" });
      return id;
    },
    get: (id) => (rows.has(id) ? { ...rows.get(id)! } : null),
    list: () => [...rows.values()].reverse().map((r) => ({ ...r })),
    progress: (id, n) => { rows.get(id)!.current_chapter = n; },
    status: (id, status, x) => {
      const r = rows.get(id)!;
      r.status = status;
      r.error = x?.error ?? null;
      if (status === "completed") r.epub_path = x?.epubPath ?? null;
    },
    remove: (id) => { rows.delete(id); },
  };
  return store;
}

const chapterPage = (n: number) => `<div id="chapter-content"><p>Words of ${n}.</p></div>`;
const novel = (n: number, title = "Iron"): NovelInfo => ({
  url: novelUrl, title, author: "A", genres: [], status: "", rating: "", description: "", thumbnail: `${NF}/c.webp`, totalChapters: n,
  chapters: Array.from({ length: n }, (_, i) => ({ title: `Chapter ${i + 1}`, url: `${NF}/iron/${i + 1}.html` })),
});

function rig(page: (n: number, signal?: AbortSignal) => Promise<string>, file: () => Promise<Buffer> = async () => WEBP, dir = tmp(), store = memoryStore()) {
  const asked: number[] = [];
  const events: DownloadProgressEvent[] = [];
  const books: string[] = [];
  const filled: number[][] = [];
  const m = new DownloadManager({
    store, parts: new PartStore(path.join(dir, "parts")), booksDir: dir, tell: (e) => events.push(e), onBook: async (f, n) => { books.push(f); filled.push(n); },
    fetcher: { page: (url, _s, _w, signal) => { const n = Number(/(\d+)\.html/.exec(url)![1]); asked.push(n); return page(n, signal); }, file },
  });
  return { m, asked, events, books, filled, dir, store, parts: () => (fs.existsSync(path.join(dir, "parts")) ? fs.readdirSync(path.join(dir, "parts")) : []) };
}
const chapterIn = (file: string, n: number) => new AdmZip(file).readAsText(`OEBPS/ch${n}.xhtml`);

test("discover: a download makes the book, in order, and tidies up", async () => {
  const r = rig(async (n) => chapterPage(n));
  const id = r.m.queue("novelfull", novel(12));
  await r.m.idle();
  const row = r.store.get(id)!;
  assert.deepEqual([row.status, row.error, row.current_chapter], ["completed", null, 12]);
  assert.deepEqual(r.books, [row.epub_path]);
  for (const n of [1, 10, 12]) assert.ok(chapterIn(row.epub_path!, n).includes(`Words of ${n}.`));
  assert.deepEqual(r.parts(), []);
  assert.equal(r.events[r.events.length - 1].status, "completed");
});

test("discover: stop keeps the chapters; carrying on asks only for the rest, also after a restart", async () => {
  const hold = (n: number, signal?: AbortSignal) => n < 4 ? Promise.resolve(chapterPage(n)) : new Promise<string>((_, no) => signal!.addEventListener("abort", () => no(new Error("aborted"))));
  const r = rig(hold);
  const id = r.m.queue("novelfull", novel(6));
  while (!r.asked.includes(4)) await new Promise((x) => setTimeout(x, 1));
  r.m.cancel(id);
  await r.m.idle();
  assert.deepEqual([r.store.get(id)!.status, r.store.get(id)!.current_chapter, r.books.length], ["cancelled", 3, 0]);

  fs.appendFileSync(path.join(r.dir, "parts", `${id}.jsonl`), `\n{"url":"${NF}/iron/4.html","ht`); // cut short by a crash
  r.store.status(id, "downloading"); // as Codex leaves it when closed
  const again = rig(async (n) => chapterPage(n), undefined, r.dir, r.store);
  again.m.resume();
  await again.m.idle();
  assert.deepEqual(again.asked, [4, 5, 6]);
  assert.equal(r.store.get(id)!.status, "completed");
  assert.ok(chapterIn(r.store.get(id)!.epub_path!, 2).includes("Words of 2."));
});

test("discover: stopping while the cover loads makes no book", async () => {
  let id = 0;
  const r = rig(async (n) => chapterPage(n), async () => { r.m.cancel(id); return WEBP; });
  id = r.m.queue("novelfull", novel(2));
  await r.m.idle();
  assert.equal(r.store.get(id)!.status, "cancelled");
  assert.deepEqual([r.books, fs.readdirSync(r.dir)], [[], ["parts"]]);
});

test("discover: a missing chapter is marked, and looked for again into the same book", async () => {
  let there = false;
  const r = rig(async (n) => { if (n === 2 && !there) throw new SiteError("gone", "gone"); return n === 3 && !there ? "<p>empty</p>" : chapterPage(n); });
  const id = r.m.queue("novelfull", novel(4));
  await r.m.idle();
  const first = r.store.get(id)!;
  assert.deepEqual([first.status, first.error], ["completed", "2 chapters were missing on NovelFull"]);
  assert.match(chapterIn(first.epub_path!, 2), /had no text for this chapter/);
  assert.match(chapterIn(first.epub_path!, 4), /Words of 4/, "numbers stay in step");
  there = true;
  r.asked.length = 0;
  r.m.retry(id);
  await r.m.idle();
  assert.deepEqual(r.asked, [2, 3]);
  assert.deepEqual([r.store.get(id)!.error, r.store.get(id)!.epub_path], [null, first.epub_path]);
  assert.match(chapterIn(first.epub_path!, 2), /Words of 2/);
});

test("discover: a site that gives up stops the download with its reason, and the next one still runs", async () => {
  let down = true;
  const r = rig(async (n) => { if (n === 3 && down) throw new SiteError("busy", "NovelFull isn't answering."); return chapterPage(n); });
  const a = r.m.queue("novelfull", novel(4));
  const b = r.m.queue("novelfull", novel(2));
  await r.m.idle();
  assert.deepEqual([r.store.get(a)!.status, r.store.get(a)!.error, r.store.get(a)!.current_chapter], ["failed", "NovelFull isn't answering.", 2]);
  assert.equal(r.store.get(b)!.status, "completed");
  r.m.clearFinished();
  assert.deepEqual(r.store.list().map((x) => x.id), [a], "one that can be carried on stays");
  down = false;
  r.m.retry(a);
  await r.m.idle();
  assert.equal(path.basename(r.store.get(a)!.epub_path!), "Iron (2).epub");

  const changed = rig(async () => "<p>new look</p>");
  const c = changed.m.queue("novelfull", novel(50));
  await changed.m.idle();
  assert.equal(changed.store.get(c)!.status, "failed");
  assert.equal(changed.asked.length, 5);
  changed.m.remove(c);
  assert.deepEqual(changed.parts(), []);
});

test("discover: a cover that fails doesn't cost the book", async () => {
  const r = rig(async (n) => chapterPage(n), async () => { throw new SiteError("gone", "gone"); });
  const id = r.m.queue("novelfull", novel(1));
  await r.m.idle();
  assert.equal(r.store.get(id)!.status, "completed");
});

test("discover: filling in a missing chapter moves nothing else, whatever happens to the cover", async () => {
  for (const [coverFirst, coverLater] of [[true, false], [false, true]]) {
    let again = false;
    const r = rig(
      async (n) => { if (n === 2 && !again) throw new SiteError("gone", "gone"); return chapterPage(n); },
      async () => { if (again ? coverLater : coverFirst) return WEBP; throw new SiteError("gone", "gone"); },
    );
    const id = r.m.queue("novelfull", novel(4));
    await r.m.idle();
    const file = r.store.get(id)!.epub_path!;
    const cache = new BookContentCache({ parse: parseBookContentV2 });
    const before = await cache.getBook(file);
    const outline = await cache.getOutline(file);
    again = true;
    r.m.retry(id);
    await r.m.idle();
    const after = await cache.getBook(file);
    assert.deepEqual(r.filled, [[], [2]]);
    assert.deepEqual(after.chapters.map((c) => [c.index, c.id, c.title]), before.chapters.map((c) => [c.index, c.id, c.title]));
    const changed = after.chapters.filter((c, i) => c.sourceHash !== before.chapters[i].sourceHash);
    assert.deepEqual(changed.map((c) => c.title), ["Chapter 2"], "every other paragraph keeps its id");
    assert.notDeepEqual(await cache.getOutline(file), outline, "the cached book is replaced");
    assert.match(extractMetadata(file).cover, /^data:image/, "the cover is there either way");
  }
});

test("discover: what Codex made of an empty chapter is forgotten once it has text; the reader's score stays", async () => {
  const dir = tmp();
  const file = path.join(dir, "x.epub");
  await writeEpub(file, { title: "x", author: "", url: "u", cover: WEBP, chapters: [1, 2, 3].map((n) => ({ title: `Chapter ${n}`, html: `<p>${n}</p>` })) });
  const book = await parseBookContentV2(file, "EPUB");
  const db = await openSqlJsDb();
  runMigrations(db, [{ area: "knowledge", migrations: knowledgeMigrations }, { area: "heat", migrations: heatMigrations }], () => {});
  const heat = new HeatStore(db);
  for (const c of book.chapters) {
    heat.putScore(file, c, 10, "quiet");
    db.run("INSERT INTO knowledge_runs (file_path, chapter_id, chapter_index, task_version, status, created_ids, updated_at) VALUES (?, ?, ?, 1, 'done', '', 0)", [file, c.id, c.index]);
  }
  const of = (n: number) => book.chapters.find((c) => c.title === `Chapter ${n}`)!;
  heat.setReader(file, of(3), 90);
  forgetEmptyChapters(db, file, [2, 3]);
  const left = book.chapters.filter((c) => c !== of(2) && c !== of(3)).map((c) => c.id).sort();
  assert.deepEqual(db.all<{ id: string }>("SELECT chapter_id AS id FROM knowledge_runs").map((x) => x.id).sort(), left);
  assert.deepEqual(heat.list(file).filter((h) => h.ai === null).map((h) => [h.title, h.reader]), [["Chapter 3", 90]]);
  assert.equal(heat.list(file).some((h) => h.title === "Chapter 2"), false);
});
