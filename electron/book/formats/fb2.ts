/** FictionBook 2 (`.fb2`, `.fb2.zip`, `.fbz`): one XML file with the text, metadata and images. */

import AdmZip from "adm-zip";
import * as cheerio from "cheerio";
import { decodeText, declaredCharset } from "./encoding";
import { BookFormatError, collapse, escapeHtml, imageDataUri, type RawBook, type RawBookInfo, type RawSection } from "./types";

type Node = { type: string; name?: string; data?: string; attribs?: Record<string, string>; children?: Node[] };

const INLINE: Record<string, string> = { emphasis: "em", strong: "strong", strikethrough: "del", sub: "sub", sup: "sup", code: "code", a: "span", style: "span" };

function unzip(buf: Buffer): Buffer {
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) return buf;
  const entry = new AdmZip(buf).getEntries().find((e) => !e.isDirectory && /\.fb2$/i.test(e.entryName));
  if (!entry) throw new BookFormatError("There is no FB2 book inside this archive.");
  return entry.getData();
}

const kids = (n: Node | undefined): Node[] => n?.children ?? [];
/** Element name without its namespace prefix. */
const nameOf = (n: Node): string => (n.name ?? "").replace(/^.*:/, "").toLowerCase();
const named = (n: Node | undefined, name: string): Node[] => kids(n).filter((c) => c.type === "tag" && nameOf(c) === name);
const textOf = (n: Node | undefined): string =>
  !n ? "" : n.type === "text" || n.type === "cdata" && n.data ? n.data ?? "" : kids(n).map(textOf).join(nameOf(n) === "title" ? " " : "");
const hrefOf = (n: Node): string => Object.entries(n.attribs ?? {}).find(([k]) => /(^|:)href$/i.test(k))?.[1] ?? "";

class Fb2 {
  private readonly book: Node;
  private readonly images = new Map<string, Node>();

  constructor(buf: Buffer) {
    const raw = unzip(buf);
    const $ = cheerio.load(decodeText(raw, declaredCharset(raw)), { xml: { decodeEntities: true } });
    const root = $.root().get(0) as unknown as Node;
    const book = named(root, "fictionbook")[0];
    if (!book) throw new BookFormatError("This file isn't a readable FB2 book. It may be damaged.");
    this.book = book;
    for (const b of named(book, "binary")) if (b.attribs?.id) this.images.set(b.attribs.id, b);
  }

  private image(n: Node): string {
    const bin = this.images.get(hrefOf(n).replace(/^#/, ""));
    return bin ? imageDataUri(Buffer.from(textOf(bin), "base64")) : "";
  }

  info(): RawBookInfo {
    const about = named(named(this.book, "description")[0], "title-info")[0];
    const authors = named(about, "author").map((a) => {
      const full = ["first-name", "middle-name", "last-name"].map((k) => collapse(textOf(named(a, k)[0]))).filter(Boolean).join(" ");
      return full || collapse(textOf(named(a, "nickname")[0]));
    });
    const cover = named(named(about, "coverpage")[0], "image")[0];
    return {
      title: collapse(textOf(named(about, "book-title")[0])),
      author: authors.filter(Boolean).join(", "),
      cover: cover ? this.image(cover) : "",
    };
  }

  sections(): RawSection[] {
    const out: RawSection[] = [];
    named(this.book, "body").forEach((body, i) => {
      const kind = body.attribs?.name?.toLowerCase();
      if (kind === "notes" || kind === "comments" || i > 0 && kind) {
        out.push({ title: this.title(body) || (kind === "comments" ? "Comments" : "Notes"), html: this.blocks(kids(body)) });
        return;
      }
      this.walk(body, out, true);
    });
    return out.filter((s) => s.html.trim());
  }

  private title(n: Node): string {
    return collapse(textOf(named(n, "title")[0])).slice(0, 160);
  }

  /** Each innermost section is a chapter; text a part has of its own becomes a chapter too. */
  private walk(n: Node, out: RawSection[], top = false): void {
    const nested = named(n, "section");
    const own = kids(n).filter((c) => !nested.includes(c));
    // Below the top level, sections without titles are scene breaks, not chapters.
    if (nested.length === 0 || !(top && nested.length > 1) && !nested.some((s) => named(s, "title").length || named(s, "section").length)) {
      out.push({ title: this.title(n), html: this.blocks(kids(n)) });
      return;
    }
    if (own.some((c) => c.type === "tag" && nameOf(c) !== "empty-line")) out.push({ title: this.title(n), html: this.blocks(own) });
    for (const s of nested) this.walk(s, out);
  }

  private inline(nodes: Node[]): string {
    return nodes.map((n) => {
      if (n.type === "text" || n.type === "cdata") return escapeHtml(n.data ?? textOf(n));
      if (n.type !== "tag") return "";
      if (nameOf(n) === "image") { const src = this.image(n); return src ? `<img src="${src}"/>` : ""; }
      const tag = INLINE[nameOf(n)];
      return tag ? `<${tag}>${this.inline(kids(n))}</${tag}>` : this.inline(kids(n));
    }).join("");
  }

  private blocks(nodes: Node[]): string {
    return nodes.map((n) => {
      if (n.type !== "tag") return "";
      const name = nameOf(n);
      switch (name) {
        case "title": return `<h2>${named(n, "p").map((p) => this.inline(kids(p))).join(" ")}</h2>\n`;
        case "subtitle": return `<h3>${this.inline(kids(n))}</h3>\n`;
        case "p": case "v": return `<p>${this.inline(kids(n))}</p>\n`;
        case "text-author": case "date": return `<p><em>${this.inline(kids(n))}</em></p>\n`;
        case "image": { const src = this.image(n); return src ? `<img src="${src}"/>\n` : ""; }
        case "empty-line": return "";
        case "table": return `<table>${named(n, "tr").map((r) => `<tr>${kids(r).filter((c) => c.type === "tag").map((c) => `<${nameOf(c) === "th" ? "th" : "td"}>${this.inline(kids(c))}</${nameOf(c) === "th" ? "th" : "td"}>`).join("")}</tr>`).join("")}</table>\n`;
        default: return this.blocks(kids(n)); // section, epigraph, cite, poem, stanza, annotation…
      }
    }).join("");
  }
}

export function readFb2Info(buf: Buffer): RawBookInfo {
  return new Fb2(buf).info();
}

export function readFb2(buf: Buffer): RawBook {
  const book = new Fb2(buf);
  return { ...book.info(), sections: book.sections() };
}
