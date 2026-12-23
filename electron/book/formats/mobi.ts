/**
 * Kindle books: MOBI 6 (`.mobi`, `.prc`, old `.azw`), KF8 (`.azw3`) and files that hold both.
 *
 * Layout: a Palm database of records. Record 0 has the headers; then come the compressed text
 * records (PalmDOC LZ77 or HUFF/CDIC), index records (`INDX`) and images. KF8 text is split into
 * skeletons and fragments that have to be stitched back into XHTML files. When a file holds both
 * versions the KF8 one is used. DRM-protected books are refused with a clear message.
 */

import { decodeText } from "./encoding";
import { BookFormatError, collapse, imageDataUri, type RawBook, type RawBookInfo, type RawSection } from "./types";

const NONE = 0xffffffff;

// ── Palm database ───────────────────────────────────────────────────────────

class PalmDb {
  private readonly offsets: number[] = [];

  constructor(readonly buf: Buffer) {
    if (buf.length < 78) throw new BookFormatError("This file is too short to be a Kindle book.");
    const type = buf.toString("latin1", 60, 68);
    if (type !== "BOOKMOBI") {
      if (buf.toString("latin1", 0, 4) === "CONT" || buf.toString("latin1", 0, 8) === "\xeaDRMION\xee") {
        throw new BookFormatError("This is a KFX Kindle book, which Codex can't open. An AZW3, MOBI or EPUB copy will work.");
      }
      throw new BookFormatError("This file isn't a readable Kindle book. It may be damaged.");
    }
    const n = buf.readUInt16BE(76);
    if (buf.length < 78 + n * 8) throw new BookFormatError("This Kindle book is damaged or only partly downloaded.");
    for (let i = 0; i < n; i++) this.offsets.push(buf.readUInt32BE(78 + i * 8));
    this.offsets.push(buf.length);
  }

  get count(): number {
    return this.offsets.length - 1;
  }

  record(i: number): Buffer {
    if (!Number.isInteger(i) || i < 0 || i >= this.count) return Buffer.alloc(0);
    return this.buf.subarray(this.offsets[i], Math.max(this.offsets[i], this.offsets[i + 1]));
  }
}

// ── Headers ─────────────────────────────────────────────────────────────────

interface Headers {
  compression: number;
  textRecords: number;
  encryption: number;
  utf8: boolean;
  version: number;
  title: string;
  resourceStart: number;
  huff: number;
  huffCount: number;
  trailing: number;
  ncx: number;
  fragments: number;
  skeletons: number;
  exth: Map<number, Buffer[]>;
}

const u32 = (b: Buffer, at: number, fallback = NONE): number => (b.length >= at + 4 ? b.readUInt32BE(at) : fallback);

function decodeBytes(b: Buffer, utf8: boolean): string {
  return utf8 ? b.toString("utf8") : decodeText(b, "windows-1252");
}

function readHeaders(rec: Buffer): Headers {
  if (rec.length < 16) throw new BookFormatError("This Kindle book is damaged (no header).");
  const base: Headers = {
    compression: rec.readUInt16BE(0),
    textRecords: rec.readUInt16BE(8),
    encryption: rec.readUInt16BE(12),
    utf8: false, version: 1, title: "", resourceStart: NONE, huff: 0, huffCount: 0, trailing: 0,
    ncx: NONE, fragments: NONE, skeletons: NONE, exth: new Map(),
  };
  if (rec.toString("latin1", 16, 20) !== "MOBI") return base;

  const length = u32(rec, 20, 0);
  const has = (at: number) => at + 4 <= 16 + length; // fields past the header belong to EXTH
  base.utf8 = u32(rec, 28) === 65001;
  base.version = u32(rec, 36, 6);
  const titleAt = u32(rec, 84, 0), titleLen = u32(rec, 88, 0);
  if (titleAt && titleLen && titleAt + titleLen <= rec.length) base.title = decodeBytes(rec.subarray(titleAt, titleAt + titleLen), base.utf8);
  base.resourceStart = u32(rec, 108);
  base.huff = u32(rec, 112, 0);
  base.huffCount = u32(rec, 116, 0);
  if (has(240)) base.trailing = u32(rec, 240, 0);
  if (has(244)) base.ncx = u32(rec, 244);
  if (base.version >= 8 && has(252)) {
    base.fragments = u32(rec, 248);
    base.skeletons = u32(rec, 252);
  }
  if (u32(rec, 128, 0) & 0x40) {
    const at = 16 + length;
    if (rec.toString("latin1", at, at + 4) === "EXTH") {
      const n = u32(rec, at + 8, 0);
      let p = at + 12;
      for (let i = 0; i < n && p + 8 <= rec.length; i++) {
        const type = rec.readUInt32BE(p), len = rec.readUInt32BE(p + 4);
        if (len < 8) break;
        const list = base.exth.get(type) ?? [];
        list.push(rec.subarray(p + 8, p + len));
        base.exth.set(type, list);
        p += len;
      }
    }
  }
  return base;
}

const exthNumber = (h: Headers, type: number): number => {
  const v = h.exth.get(type)?.[0];
  return v && v.length >= 4 ? v.readUInt32BE(0) : NONE;
};
const exthStrings = (h: Headers, type: number): string[] =>
  (h.exth.get(type) ?? []).map((b) => collapse(unescapeEntities(decodeBytes(b, h.utf8)))).filter(Boolean);

function unescapeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => safeChar(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => safeChar(parseInt(n, 16)))
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
const safeChar = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : "");

// ── Decompression ───────────────────────────────────────────────────────────

/** Growable output buffer. */
class Out {
  buf = Buffer.allocUnsafe(8192);
  len = 0;
  private room(n: number): void {
    if (this.len + n <= this.buf.length) return;
    const next = Buffer.allocUnsafe(Math.max(this.buf.length * 2, this.len + n));
    this.buf.copy(next, 0, 0, this.len);
    this.buf = next;
  }
  byte(b: number): void { this.room(1); this.buf[this.len++] = b; }
  bytes(b: Buffer): void { this.room(b.length); b.copy(this.buf, this.len); this.len += b.length; }
  repeat(distance: number, n: number): void {
    if (distance < 1 || distance > this.len) return; // damaged data
    this.room(n);
    for (let i = 0; i < n; i++) { this.buf[this.len] = this.buf[this.len - distance]; this.len++; }
  }
  done(): Buffer { return this.buf.subarray(0, this.len); }
}

export function decompressPalmDoc(src: Buffer): Buffer {
  const out = new Out();
  for (let i = 0; i < src.length; i++) {
    const b = src[i];
    if (b >= 1 && b <= 8) { out.bytes(src.subarray(i + 1, i + 1 + b)); i += b; }
    else if (b < 0x80) out.byte(b);
    else if (b < 0xc0) {
      if (i + 1 >= src.length) break;
      const pair = ((b << 8) | src[++i]) & 0x3fff;
      out.repeat(pair >> 3, (pair & 7) + 3);
    } else { out.byte(0x20); out.byte(b ^ 0x80); }
  }
  return out.done();
}

/** HUFF/CDIC, used by large books made with Amazon's own tools. */
export function huffDecompressor(records: Buffer[]): (src: Buffer) => Buffer {
  const huff = records[0];
  if (!huff || huff.toString("latin1", 0, 4) !== "HUFF") throw new BookFormatError("This Kindle book is damaged (bad compression table).");
  const at1 = huff.readUInt32BE(8), at2 = huff.readUInt32BE(12);
  const quick = Array.from({ length: 256 }, (_, i) => {
    const x = huff.readUInt32BE(at1 + i * 4);
    return { done: (x & 0x80) !== 0, bits: x & 0x1f, max: x >>> 8 };
  });
  const limits: { min: number; max: number }[] = [{ min: 0, max: 0 }];
  for (let i = 0; i < 32; i++) limits.push({ min: huff.readUInt32BE(at2 + i * 8), max: huff.readUInt32BE(at2 + i * 8 + 4) });

  const phrases: { data: Buffer; plain: boolean; busy?: boolean }[] = [];
  for (const cdic of records.slice(1)) {
    if (cdic.toString("latin1", 0, 4) !== "CDIC") throw new BookFormatError("This Kindle book is damaged (bad compression table).");
    const body = cdic.subarray(cdic.readUInt32BE(4));
    const n = Math.min(2 ** cdic.readUInt32BE(12), cdic.readUInt32BE(8) - phrases.length);
    for (let i = 0; i < n; i++) {
      const at = body.readUInt16BE(i * 2), x = body.readUInt16BE(at);
      phrases.push({ data: body.subarray(at + 2, at + 2 + (x & 0x7fff)), plain: (x & 0x8000) !== 0 });
    }
  }

  const window32 = (b: Buffer, bit: number): number => {
    const i = bit >>> 3;
    let hi = 0;
    for (let k = 0; k < 5; k++) hi = hi * 256 + (b[i + k] ?? 0);
    return Math.floor(hi / 2 ** (8 - (bit & 7))) % 2 ** 32;
  };

  const run = (src: Buffer): Buffer => {
    const out = new Out();
    const total = src.length * 8;
    for (let bit = 0; bit < total;) {
      const bits = window32(src, bit);
      const q = quick[bits >>> 24];
      let size = q.bits, max = q.max;
      if (!q.done) {
        while (size < 32 && Math.floor(bits / 2 ** (32 - size)) < limits[size].min) size++;
        max = limits[size].max;
      }
      if (size === 0) break;
      bit += size;
      if (bit > total) break;
      const p = phrases[max - Math.floor(bits / 2 ** (32 - size))];
      if (!p) break;
      if (!p.plain) {
        if (p.busy) break; // a phrase that contains itself: damaged
        p.busy = true;
        p.data = run(p.data);
        p.plain = true;
        p.busy = false;
      }
      out.bytes(p.data);
    }
    return out.done();
  };
  return run;
}

function bitCount(x: number): number {
  let n = 0;
  for (; x > 0; x >>>= 1) n += x & 1;
  return n;
}

/** Text records can end with extra data that isn't text (described by the header's flags). */
function trimTrailing(rec: Buffer, flags: number): Buffer {
  let end = rec.length;
  for (let i = bitCount(flags >>> 1); i > 0; i--) {
    let size = 0;
    for (const b of rec.subarray(Math.max(0, end - 4), end)) {
      if (b & 0x80) size = 0;
      size = (size << 7) | (b & 0x7f);
    }
    end = Math.max(0, end - size);
  }
  if (flags & 1 && end > 0) end = Math.max(0, end - ((rec[end - 1] & 3) + 1));
  return rec.subarray(0, end);
}

// ── Index records ───────────────────────────────────────────────────────────

interface IndexEntry { name: string; tags: Map<number, number[]> }

/** Forward variable-length integer: 7 bits per byte, the last byte has its high bit set. */
function varInt(b: Buffer, at: number): { value: number; size: number } {
  let value = 0, size = 0;
  while (size < 4 && at + size < b.length) {
    const x = b[at + size++];
    value = value * 128 + (x & 0x7f);
    if (x & 0x80) break;
  }
  return { value, size: Math.max(1, size) };
}

function readIndex(at: number, load: (i: number) => Buffer, utf8: boolean): { entries: IndexEntry[]; strings: Map<number, string> } {
  const entries: IndexEntry[] = [];
  const strings = new Map<number, string>();
  const head = load(at);
  if (head.toString("latin1", 0, 4) !== "INDX") return { entries, strings };
  const recordCount = head.readUInt32BE(24), stringRecords = u32(head, 52, 0);
  const tagx = head.subarray(head.readUInt32BE(4));
  if (tagx.toString("latin1", 0, 4) !== "TAGX") return { entries, strings };
  const controlBytes = tagx.readUInt32BE(8);
  const table: number[][] = [];
  for (let p = 12; p + 4 <= tagx.readUInt32BE(4); p += 4) table.push([...tagx.subarray(p, p + 4)]);

  for (let i = 0; i < stringRecords; i++) {
    const rec = load(at + recordCount + 1 + i);
    for (let p = 0; p < rec.length;) {
      const { value, size } = varInt(rec, p);
      strings.set(i * 0x10000 + p, decodeBytes(rec.subarray(p + size, p + size + value), utf8));
      p += size + value;
    }
  }

  for (let i = 0; i < recordCount; i++) {
    const rec = load(at + 1 + i);
    if (rec.toString("latin1", 0, 4) !== "INDX") continue;
    const idxt = rec.readUInt32BE(20), n = rec.readUInt32BE(24);
    for (let j = 0; j < n; j++) {
      if (idxt + 6 + j * 2 > rec.length) break;
      const p0 = rec.readUInt16BE(idxt + 4 + j * 2);
      const nameLen = rec[p0];
      const name = rec.toString("latin1", p0 + 1, p0 + 1 + nameLen);
      const control = p0 + 1 + nameLen;
      let p = control + controlBytes, c = 0;
      const plan: { tag: number; perValue: number; count?: number; bytes?: number }[] = [];
      for (const [tag, perValue, mask, end] of table) {
        if (end & 1) { c++; continue; }
        const v = (rec[control + c] ?? 0) & mask;
        if (v === 0) continue;
        if (v === mask && bitCount(mask) > 1) {
          const { value, size } = varInt(rec, p);
          p += size;
          plan.push({ tag, perValue, bytes: value });
        } else {
          let shift = 0;
          while (!((mask >> shift) & 1)) shift++;
          plan.push({ tag, perValue, count: v >> shift });
        }
      }
      const tags = new Map<number, number[]>();
      for (const t of plan) {
        const values: number[] = [];
        if (t.count !== undefined) {
          for (let k = 0; k < t.count * t.perValue; k++) { const { value, size } = varInt(rec, p); values.push(value); p += size; }
        } else {
          for (const stop = p + t.bytes!; p < stop;) { const { value, size } = varInt(rec, p); values.push(value); p += size; }
        }
        tags.set(t.tag, values);
      }
      entries.push({ name, tags });
    }
  }
  return { entries, strings };
}

interface TocPoint { label: string; level: number; offset: number; fid?: number }

function readToc(h: Headers, load: (i: number) => Buffer): TocPoint[] {
  if (h.ncx === NONE) return [];
  const { entries, strings } = readIndex(h.ncx, load, h.utf8);
  return entries.map((e) => ({
    label: collapse(unescapeEntities(strings.get(e.tags.get(3)?.[0] ?? -1) ?? "")),
    level: e.tags.get(4)?.[0] ?? 0,
    offset: e.tags.get(1)?.[0] ?? 0,
    fid: e.tags.get(6)?.[0],
  })).filter((e) => e.label);
}

// ── The book ────────────────────────────────────────────────────────────────

class MobiFile {
  readonly db: PalmDb;
  readonly h: Headers;
  /** First record of the version in use (non-zero for the KF8 half of a combined file). */
  readonly start: number = 0;
  private readonly first: Headers;

  constructor(buf: Buffer) {
    this.db = new PalmDb(buf);
    this.first = readHeaders(this.db.record(0));
    this.h = this.first;
    const boundary = exthNumber(this.first, 121);
    if (this.first.version < 8 && boundary !== NONE && boundary < this.db.count) {
      try {
        const kf8 = readHeaders(this.db.record(boundary));
        if (kf8.version >= 8) { this.h = kf8; this.start = boundary; }
      } catch { /* damaged KF8 half: read the MOBI 6 one */ }
    }
  }

  load = (i: number): Buffer => this.db.record(this.start + i);

  image(i: number): string {
    const start = this.first.resourceStart;
    return start === NONE || i < 0 || i === NONE ? "" : imageDataUri(this.db.record(start + i));
  }

  info(): RawBookInfo {
    const any = (type: number) => [...exthStrings(this.h, type), ...exthStrings(this.first, type)];
    const palmName = this.db.buf.toString("latin1", 0, 32).replace(/\0[\s\S]*$/, "").replace(/_/g, " ");
    const authors = exthStrings(this.h, 100).length ? exthStrings(this.h, 100) : exthStrings(this.first, 100);
    let cover = "";
    for (const h of [this.h, this.first]) cover ||= this.image(exthNumber(h, 201)) || this.image(exthNumber(h, 202));
    return {
      title: any(503)[0] || collapse(unescapeEntities(this.h.title || this.first.title)) || collapse(palmName),
      author: authors.join(", "),
      cover,
    };
  }

  text(): Buffer {
    const { h } = this;
    if (h.encryption !== 0) throw new BookFormatError("This book is protected by DRM, so Codex can't open it. A DRM-free copy will work.");
    let unpack: (b: Buffer) => Buffer;
    if (h.compression === 1) unpack = (b) => b;
    else if (h.compression === 2) unpack = decompressPalmDoc;
    else if (h.compression === 17480) unpack = huffDecompressor(Array.from({ length: h.huffCount }, (_, i) => this.load(h.huff + i)));
    else throw new BookFormatError("This Kindle book uses a compression Codex doesn't know.");
    const parts: Buffer[] = [];
    for (let i = 1; i <= h.textRecords; i++) parts.push(unpack(trimTrailing(this.load(i), h.trailing)));
    const all = Buffer.concat(parts);
    if (all.length === 0) throw new BookFormatError("This Kindle book has no text in it. It may be damaged.");
    return all;
  }

  sections(): RawSection[] {
    const text = this.text();
    return this.h.version >= 8 && this.h.skeletons !== NONE ? this.kf8Sections(text) : this.mobi6Sections(text);
  }

  // ── KF8 ──

  private kf8Sections(text: Buffer): RawSection[] {
    const skeletons = readIndex(this.h.skeletons, this.load, this.h.utf8).entries;
    const fragments = this.h.fragments === NONE ? [] : readIndex(this.h.fragments, this.load, this.h.utf8).entries;
    const titles = new Map<number, string>(); // skeleton index → label
    const files: { html: string; firstFrag: number; frags: number }[] = [];
    let f = 0;
    for (const s of skeletons) {
      const count = s.tags.get(1)?.[0] ?? 0;
      const [offset = 0, length = 0] = s.tags.get(6) ?? [];
      let body = text.subarray(offset, offset + length);
      const base = offset + length;
      let used = 0;
      const own = fragments.slice(f, f + count);
      for (const frag of own) {
        const [, size = 0] = frag.tags.get(6) ?? [];
        const at = Math.min(Math.max(0, parseInt(frag.name, 10) - offset), body.length);
        // Fragments of one file are stored back to back, right after its skeleton.
        body = Buffer.concat([body.subarray(0, at), text.subarray(base + used, base + used + size), body.subarray(at)]);
        used += size;
      }
      files.push({ html: decodeBytes(body, this.h.utf8), firstFrag: f, frags: count });
      f += count;
    }
    if (files.length === 0) return [{ title: "", html: this.kf8Html(decodeBytes(text, this.h.utf8)) }];

    for (const t of readToc(this.h, this.load)) {
      if (t.fid === undefined) continue;
      const i = files.findIndex((x) => t.fid! >= x.firstFrag && t.fid! < x.firstFrag + Math.max(1, x.frags));
      if (i >= 0 && !titles.has(i)) titles.set(i, t.label);
    }
    return files.map((x, i) => ({ title: titles.get(i) ?? "", html: this.kf8Html(x.html) }));
  }

  private kf8Html(html: string): string {
    return html.replace(/(["'])kindle:embed:([0-9A-V]+)[^"']*\1/gi, (_, q: string, id: string) => `${q}${this.image(parseInt(id, 32) - 1)}${q}`)
      // Covers and full-page art often sit in an SVG wrapper, which the sanitizer drops.
      .replace(/<svg\b[\s\S]*?<\/svg>/gi, (svg) =>
        [...svg.matchAll(/href=["'](data:image\/[^"']+)["']/gi)].map((m) => `<img src="${m[1]}"/>`).join(""));
  }

  // ── MOBI 6 ──

  private mobi6Sections(text: Buffer): RawSection[] {
    // One char per byte, so offsets from the table of contents can be used as they are.
    const raw = text.toString("latin1");
    const cuts = new Map<number, string>();
    const toc = readToc(this.h, this.load);
    const points = toc.length ? toc : linkedToc(raw, this.h.utf8);
    const top = Math.min(...points.map((p) => p.level));
    for (const p of points) {
      // Nested entries (sections inside chapters) only count when the top level is a lone "part".
      if (p.offset <= 0 || p.offset >= raw.length || (p.level > top && points.filter((x) => x.level === top).length > 2)) continue;
      const at = tagStart(raw, p.offset);
      if (!cuts.has(at)) cuts.set(at, p.label);
    }
    // The printed contents page is its own section, so it doesn't end up inside a chapter.
    const page = contentsPage(raw);
    if (page) {
      if (!cuts.has(page.end)) cuts.set(page.end, "");
      cuts.set(page.start, "Contents");
    }
    if (points.length < 2) {
      for (const m of raw.matchAll(/<mbp:pagebreak\b[^>]*>/gi)) cuts.set(m.index, "");
    }
    const at = [0, ...[...cuts.keys()].filter((x) => x > 0).sort((a, b) => a - b), raw.length];
    const out: RawSection[] = [];
    for (let i = 0; i + 1 < at.length; i++) {
      const html = decodeBytes(text.subarray(at[i], at[i + 1]), this.h.utf8);
      out.push({ title: cuts.get(at[i]) ?? "", html: this.mobi6Html(html) });
    }
    return out;
  }

  private mobi6Html(html: string): string {
    return html
      .replace(/<head\b[\s\S]*?<\/head>/gi, "")
      .replace(/<\/?(?:html|body|guide|reference)\b[^>]*>/gi, "")
      .replace(/<\/?mbp:[^>]*>/gi, "")
      .replace(/<img\b[^>]*?\brecindex=["']?0*(\d+)["']?[^>]*>/gi, (_, n: string) => {
        const src = this.image(Number(n) - 1);
        return src ? `<img src="${src}"/>` : "";
      });
  }
}

/** If `at` falls inside a tag, move back to where the tag starts. */
function tagStart(raw: string, at: number): number {
  const open = raw.lastIndexOf("<", at), close = raw.lastIndexOf(">", at - 1);
  return open > close && at - open < 2000 ? open : at;
}

/** Where the book's guide says its contents page is. */
function contentsPage(raw: string): { start: number; end: number } | null {
  const ref = /<reference\b[^>]*\btype=["']?toc["']?[^>]*>/i.exec(raw)?.[0];
  const start = Number(/filepos=["']?0*(\d+)/i.exec(ref ?? "")?.[1] ?? NaN);
  if (!Number.isFinite(start) || start >= raw.length) return null;
  const next = raw.indexOf("<mbp:pagebreak", start);
  return { start: tagStart(raw, start), end: next < 0 ? raw.length : next };
}

/** Older files have no index, only a contents page of `filepos` links. */
function linkedToc(raw: string, utf8: boolean): TocPoint[] {
  const at = contentsPage(raw);
  if (!at) return [];
  const page = raw.slice(at.start, at.end);
  const out: TocPoint[] = [];
  for (const m of page.matchAll(/<a\b[^>]*\bfilepos=["']?0*(\d+)["']?[^>]*>([\s\S]*?)<\/a>/gi)) {
    const label = collapse(unescapeEntities(decodeBytes(Buffer.from(m[2].replace(/<[^>]+>/g, ""), "latin1"), utf8)));
    if (label) out.push({ label, level: 0, offset: Number(m[1]) });
  }
  return out;
}

export function readMobiInfo(buf: Buffer): RawBookInfo {
  return new MobiFile(buf).info();
}

export function readMobi(buf: Buffer): RawBook {
  const file = new MobiFile(buf);
  return { ...file.info(), sections: file.sections() };
}
