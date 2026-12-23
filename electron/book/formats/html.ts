/** A book saved as one web page. Local pictures are inlined; anything on the network is dropped. */

import fs from "fs";
import path from "path";
import * as cheerio from "cheerio";
import { decodeText, declaredCharset } from "./encoding";
import { collapse, imageDataUri, type RawBook, type RawBookInfo, type RawSection } from "./types";

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const CUT = "codex-chapter-cut";

function load(buf: Buffer) {
  return cheerio.load(decodeText(buf, declaredCharset(buf)));
}

const isBelow = (rel: string): boolean => !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);

/** A picture file next to the page (same folder or below). Null for anything else. */
function localFile(src: string, dir: string): { file: string; rel: string } | null {
  if (!src || /^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith("//")) return null;
  try {
    const root = fs.realpathSync(dir);
    const asked = path.resolve(root, decodeURIComponent(src.split(/[?#]/)[0]));
    const file = fs.realpathSync(asked); // a link must not lead outside either
    const rel = path.relative(root, asked);
    if (!isBelow(rel) || !isBelow(path.relative(root, file))) return null;
    const st = fs.statSync(file);
    return st.isFile() && st.size <= MAX_IMAGE_BYTES ? { file, rel } : null;
  } catch {
    return null;
  }
}

function localImage(src: string, dir: string): string {
  if (/^data:image\//i.test(src)) return src;
  const found = localFile(src, dir);
  try {
    return found ? imageDataUri(fs.readFileSync(found.file)) : "";
  } catch {
    return "";
  }
}

/** The pictures a page shows from its own folder, so a backup can keep them with it. */
export function localPictures(buf: Buffer, dir: string): { file: string; rel: string }[] {
  const $ = load(buf);
  const out = new Map<string, { file: string; rel: string }>();
  const add = (src: string | undefined) => {
    const p = localFile(src ?? "", dir);
    if (p && imageDataUri(fs.readFileSync(p.file))) out.set(p.rel, { file: p.file, rel: p.rel.split(path.sep).join("/") });
  };
  $("img").each((_, el) => add($(el).attr("src")));
  add($('meta[name="og:image" i], meta[property="og:image" i]').first().attr("content"));
  return [...out.values()];
}

function infoFrom($: cheerio.CheerioAPI, dir: string): RawBookInfo {
  const meta = (name: string) => collapse($(`meta[name="${name}" i], meta[property="${name}" i]`).first().attr("content") ?? "");
  const cover = meta("og:image");
  return {
    title: collapse($("title").first().text()) || meta("og:title") || meta("dc.title") || collapse($("h1").first().text()),
    author: meta("author") || meta("dc.creator"),
    cover: cover ? localImage(cover, dir) : "",
  };
}

export function readHtmlInfo(buf: Buffer, dir: string): RawBookInfo {
  return infoFrom(load(buf), dir);
}

/** Split a page into chapters at its headings. Shared with other formats that arrive as one page. */
export function readHtml(buf: Buffer, dir: string): RawBook {
  const $ = load(buf);
  const info = infoFrom($, dir);
  $("script, style, noscript, template, iframe, form, nav").remove();
  $("img").each((_, el) => {
    const src = localImage($(el).attr("src") ?? "", dir);
    if (src) $(el).attr("src", src);
    else $(el).remove();
  });

  // The highest heading level used at least twice marks the chapters.
  const level = ["h1", "h2", "h3"].find((h) => $(`body ${h}`).length >= 2);
  const titles: string[] = [""];
  if (level) {
    $(`body ${level}`).each((_, el) => {
      titles.push(collapse($(el).text()).slice(0, 160));
      $(el).before(`<!--${CUT}-->`);
    });
  }
  const sections: RawSection[] = ($("body").html() ?? "").split(`<!--${CUT}-->`).map((html, i) => ({ title: titles[i] ?? "", html }));
  return { ...info, sections };
}
