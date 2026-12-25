/**
 * NovelFull and NovelHall, as their pages were in December 2026 (electron/discover.test.ts). Only
 * reading of pages happens here; `get` does the asking. A page that no longer has the parts we look
 * for is an error, never an empty answer.
 */

import type { CheerioAPI } from "cheerio";
import { chapterHtml } from "./chapter-text";
import { SiteError, type ChapterLink, type NovelInfo, type NovelSearchResult, type SearchPage } from "./types";

/** cheerio takes ~180 ms to load and only Discover needs it, so load it on first use. */
function load(html: string): CheerioAPI {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return (require("cheerio") as typeof import("cheerio")).load(html);
}

export type GetPage = (url: string) => Promise<string>;

export interface NovelSite {
  id: string;
  name: string;
  url: string;
  /** What its search looks through. */
  searches: "title" | "title and author";
  /** Today's address of a page of this site, or null for any other address. */
  address(url: string): string | null;
  search(words: string, page: number, get: GetPage): Promise<SearchPage>;
  novel(url: string, get: GetPage): Promise<NovelInfo>;
  /** Clean XHTML paragraphs. */
  chapter(html: string, title: string): string;
}

const words = (s: string | undefined) => (s ?? "").replace(/[\s\u00a0]+/g, " ").trim();
const known = (s: string) => (/^(n\/?a|unknown|updating)$/i.test(s) ? "" : s);
const changed = (site: string) => new SiteError("changed", `${site} has changed its pages, so Codex can't read them until it is updated.`);

function absolute(base: string, href: string | undefined): string {
  if (!href) return "";
  try {
    const u = new URL(href, base);
    return u.protocol === "https:" || u.protocol === "http:" ? u.toString() : "";
  } catch {
    return "";
  }
}

const slugOf = (url: string) => new URL(url).pathname.replace(/^\/|\/$/g, "");

/** Addresses on any of the site's hosts, moved to the one in use. */
function addressOn(base: string, hosts: readonly string[]) {
  return (url: string): string | null => {
    try {
      const u = new URL(url);
      return /^https?:$/.test(u.protocol) && hosts.includes(u.host) ? base + u.pathname + u.search : null;
    } catch {
      return null;
    }
  };
}

/** "Chapter 12 Chapter 12: Rain" is "Chapter 12: Rain". */
export function chapterTitle(raw: string): string {
  return words(raw).replace(/^(chapter\s+(\d+))\s*[:–—-]?\s*(?=chapter\s+\2(?!\d))/i, "");
}

/** In the site's order, each address once. */
function chapterLinks(base: string, found: { title: string; href: string | undefined }[]): ChapterLink[] {
  const byUrl = new Map<string, ChapterLink>();
  for (const { title, href } of found) {
    const url = absolute(base, href);
    if (url && !byUrl.has(url)) byUrl.set(url, { title: chapterTitle(title) || `Chapter ${byUrl.size + 1}`, url });
  }
  return [...byUrl.values()];
}

/** The rest of a list's pages, two at a time. Any that fails fails the lot: a book must not have holes. */
async function restOfPages(urls: string[], get: GetPage): Promise<string[]> {
  const pages: string[] = new Array(urls.length);
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (next < urls.length && !failed) {
      const i = next++;
      try {
        pages[i] = await get(urls[i]);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  };
  await Promise.all([worker(), worker()]);
  return pages;
}

const paragraphs = ($: CheerioAPI, selector: string): string => {
  const el = $(selector).first();
  const each = el.find("p").map((_i, p) => words($(p).text())).get().filter(Boolean);
  return each.length ? each.join("\n\n") : words(el.text());
};

// ── NovelFull ─────────────────────────────────────────────

/** novelfull.net has the same novels at the same addresses, but asks programs not to use its search. */
const NF = "https://novelfull.com";
const nfPages = ($: CheerioAPI, within: string): number =>
  Math.max(1, ...$(`${within} .pagination a`).map((_i, a) => Number(/[?&]page=(\d+)/.exec($(a).attr("href") ?? "")?.[1] ?? 1)).get());
const nfRows = ($: CheerioAPI) => $("#list-chapter ul.list-chapter a").map((_i, a) => ({ title: $(a).text(), href: $(a).attr("href") })).get();

const novelfull: NovelSite = {
  id: "novelfull",
  name: "NovelFull",
  url: NF,
  searches: "title",
  address: addressOn(NF, ["novelfull.com", "www.novelfull.com", "novelfull.net", "www.novelfull.net"]),

  async search(keyword, page, get) {
    const $ = load(await get(`${NF}/search?keyword=${encodeURIComponent(keyword)}${page > 1 ? `&page=${page}` : ""}`));
    const list = $("#list-page .list-truyen").first();
    if (!list.length) throw changed("NovelFull");
    const results: NovelSearchResult[] = [];
    list.find(".row").each((_i, el) => {
      const link = $(el).find(".truyen-title a").first();
      const url = absolute(NF, link.attr("href"));
      const title = words(link.text());
      if (!title || !url) return;
      const img = $(el).find("img").first();
      results.push({ title, url, slug: slugOf(url), thumbnail: absolute(NF, img.attr("data-src") ?? img.attr("src")), author: known(words($(el).find(".author").text())) });
    });
    return { results, page, totalPages: Math.max(page, nfPages($, "#list-page")) };
  },

  async novel(url, get) {
    const $ = load(await get(url));
    const title = words($(".books h3.title").first().text()) || words($("h3.title").first().text());
    if (!title || !$("#list-chapter").length) throw changed("NovelFull");
    const fact = (name: string) => {
      const row = $(".info > div").filter((_i, el) => words($(el).find("h3").text()).toLowerCase().startsWith(name)).first();
      const links = row.find("a").map((_i, a) => words($(a).text())).get().filter(Boolean);
      return links.length ? links : [words(row.clone().children("h3").remove().end().text())].filter(Boolean);
    };

    const pages = nfPages($, "#list-chapter");
    const first = nfRows($);
    let rows = first;
    if (pages > 1) {
      // The site's own "jump to chapter" menu holds every chapter: one request instead of over a hundred.
      const id = $("#rating").attr("data-novel-id") ?? $("[data-novel-id]").first().attr("data-novel-id");
      let menu: typeof rows = [];
      if (id && /^\d+$/.test(id)) {
        try {
          const $m = load(await get(`${NF}/ajax-chapter-option?novelId=${id}`));
          menu = $m("option[value]").map((_i, o) => ({ title: $m(o).text(), href: $m(o).attr("value") })).get().filter((r) => r.href);
        } catch (err) {
          if (!(err instanceof SiteError) || err.kind !== "gone") throw err;
        }
      }
      const whole = menu.length > (pages - 1) * first.length && menu[0]?.href === first[0]?.href;
      if (whole) rows = menu;
      else {
        const rest = await restOfPages(Array.from({ length: pages - 1 }, (_, i) => `${url}?page=${i + 2}`), get);
        rows = [first, ...rest.map((html) => nfRows(load(html)))].flat();
      }
    }
    const chapters = chapterLinks(NF, rows);
    const score = words($(".small strong span").first().text());
    return {
      url, title, chapters,
      author: known(fact("author").join(", ")),
      genres: fact("genre").filter(known),
      status: known(fact("status")[0] ?? ""),
      rating: Number(score) > 0 ? `${score} out of 10` : "",
      description: paragraphs($, ".desc-text"),
      thumbnail: absolute(NF, $(".book img").first().attr("src")),
      totalChapters: chapters.length,
    };
  },

  chapter: (html, title) => chapterHtml(load(html), "#chapter-content", title),
};

// ── NovelHall ─────────────────────────────────────────────

const NH = "https://www.novelhall.com";
const nhRows = ($: CheerioAPI) => $("#morelist li a").map((_i, a) => ({ title: $(a).text(), href: $(a).attr("href") })).get();

const novelhall: NovelSite = {
  id: "novelhall",
  name: "NovelHall",
  url: NH,
  searches: "title and author",
  address: addressOn(NH, ["www.novelhall.com", "novelhall.com"]),

  /** One page of up to 50: the site has no more, and ignores a page number. */
  async search(keyword, _page, get) {
    const $ = load(await get(`${NH}/search?q=${encodeURIComponent(keyword)}`));
    // When nothing matches, a second grid suggests popular novels.
    const grid = $(".novel-card-grid").first();
    if (!grid.length) throw changed("NovelHall");
    const results: NovelSearchResult[] = [];
    grid.find(".novel-card").each((_i, el) => {
      const link = $(el).find(".novel-card-title a").first();
      const url = absolute(NH, link.attr("href"));
      const title = words(link.attr("title")) || words(link.text());
      if (!title || !url) return;
      results.push({ title, url, slug: slugOf(url), thumbnail: absolute(NH, $(el).find(".novel-card-cover img").attr("src")), author: known(words($(el).find(".novel-card-author").text())) });
    });
    return { results, page: 1, totalPages: 1 };
  },

  async novel(url, get) {
    const $ = load(await get(url));
    const title = words($(".book-info h1").first().text());
    if (!title || !$("#morelist").length) throw changed("NovelHall");
    const fact = (name: string) => {
      const text = $(".booktag .blue").map((_i, el) => words($(el).text())).get().find((t) => t.toLowerCase().startsWith(name)) ?? "";
      return known(text.replace(/^[^:：]*[:：]\s*/, ""));
    };
    const ranges = $("#catalog-ranges a").map((_i, a) => absolute(NH, $(a).attr("href"))).get().filter((u) => /\/chapters\/\d+\/$/.test(u));
    const rest = await restOfPages([...new Set(ranges)], get);
    const chapters = chapterLinks(NH, [nhRows($), ...rest.map((html) => nhRows(load(html)))].flat());
    const about = $(".js-close-wrap").first().clone();
    about.find("button").remove();
    const status = fact("status");
    return {
      url, title, chapters,
      author: fact("author"),
      genres: $(".booktag a.red").map((_i, a) => words($(a).text())).get().filter(Boolean),
      status: /^active$/i.test(status) ? "Ongoing" : status,
      rating: "",
      description: about.find("p").map((_i, p) => words($(p).text())).get().filter(Boolean).join("\n\n") || words(about.text()),
      thumbnail: absolute(NH, $(".book-img img").first().attr("src") ?? $(".img-thumbnail").first().attr("src")),
      totalChapters: chapters.length,
    };
  },

  chapter: (html, title) => chapterHtml(load(html), "#htmlContent", title),
};

export const SITES: readonly NovelSite[] = [novelfull, novelhall];

export function siteById(id: string): NovelSite {
  const site = SITES.find((s) => s.id === id);
  if (!site) throw new Error("Codex doesn't know this site.");
  return site;
}
