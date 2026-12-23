/**
 * Text decoding for files that don't reliably say how they are encoded (TXT, HTML, FB2).
 * Order: byte-order mark, declared charset, valid UTF-8, then a guess between the East Asian
 * encodings and the Western / Cyrillic single-byte ones.
 */

function decode(buf: Uint8Array, label: string, fatal = false): string | null {
  try {
    return new TextDecoder(label, { fatal }).decode(buf);
  } catch {
    return null; // unknown label, or invalid bytes with `fatal`
  }
}

/** Valid UTF-8, allowing a sequence cut off at the very end (a file read in part). */
function decodeUtf8(buf: Uint8Array): string | null {
  for (let cut = 0; cut <= 3 && cut < buf.length; cut++) {
    const s = decode(cut ? buf.subarray(0, buf.length - cut) : buf, "utf-8", true);
    if (s !== null) return s;
  }
  return null;
}

/** UTF-16 without a mark: Latin text leaves almost every other byte zero. */
function guessUtf16(buf: Uint8Array): "utf-16le" | "utf-16be" | null {
  const n = Math.min(buf.length, 4096) & ~1;
  if (n < 8) return null;
  let even = 0, odd = 0;
  for (let i = 0; i < n; i += 2) {
    if (buf[i] === 0) even++;
    if (buf[i + 1] === 0) odd++;
  }
  if (odd > n * 0.2 && even < n * 0.05) return "utf-16le";
  if (even > n * 0.2 && odd < n * 0.05) return "utf-16be";
  return null;
}

const COMMON_HAN = new Set("的一是不了人我在有他这這为為之大来來以个個中上们們到说說国國和地也子时時道出而要于就下得可你年生");

function scoreEastAsian(text: string): number {
  let good = 0, bad = 0, total = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0)!;
    if (c < 0x80) continue;
    total++;
    if ((c >= 0x3040 && c <= 0x30ff) || (c >= 0xac00 && c <= 0xd7a3) || COMMON_HAN.has(ch)) good += 3;
    else if (c >= 0x3000 && c <= 0x303f) good += 1;
    else if (c >= 0xff61 && c <= 0xff9f) bad += 2; // half-width kana: nearly always a wrong guess
    else if (c === 0xfffd || (c >= 0xe000 && c <= 0xf8ff)) bad += 5;
  }
  return total ? (good - bad) / total : -1;
}

function guessLegacy(buf: Uint8Array): string {
  const sample = buf.subarray(0, 64 * 1024);
  let high = 0, letters = 0, cyrillic = 0;
  for (const b of sample) {
    if (b >= 0x80) high++;
    if (b >= 0xc0) cyrillic++;
    if (b > 0x40) letters++;
  }
  const share = letters ? high / letters : 0;
  // Accented Western text: only a few bytes are above ASCII.
  if (share < 0.25) return "windows-1252";

  let best = "", bestScore = 0.45;
  for (const label of ["gb18030", "shift_jis", "big5", "euc-kr"]) {
    const s = decode(sample, label);
    if (s === null) continue;
    const score = scoreEastAsian(s);
    if (score > bestScore) { best = label; bestScore = score; }
  }
  if (best) return best;
  if (cyrillic / Math.max(1, high) > 0.8) return "windows-1251";
  return "windows-1252";
}

export function decodeText(buf: Uint8Array, declared?: string | null): string {
  const strip = (s: string) => (s.charCodeAt(0) === 0xfeff ? s.slice(1) : s);
  if (buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) return strip(decode(buf, "utf-8")!);
  if (buf[0] === 0xff && buf[1] === 0xfe) return strip(decode(buf, "utf-16le")!);
  if (buf[0] === 0xfe && buf[1] === 0xff) return strip(decode(buf, "utf-16be") ?? "");
  const wide = guessUtf16(buf);
  if (wide) return strip(decode(buf, wide) ?? "");
  // Files often lie about being UTF-8, so a declared charset is only trusted if the bytes fit it.
  if (declared && !/^utf-?16/i.test(declared)) {
    const s = decode(buf, declared.trim(), true);
    if (s !== null) return strip(s);
  }
  return strip(decodeUtf8(buf) ?? decode(buf, guessLegacy(buf)) ?? Buffer.from(buf).toString("latin1"));
}

/** `encoding="…"` / `charset=…` from the first bytes of an XML or HTML file. */
export function declaredCharset(buf: Uint8Array): string | null {
  const head = Buffer.from(buf.subarray(0, 2048)).toString("latin1");
  const m = /^\s*<\?xml[^>]*\bencoding=["']([\w.:-]+)["']/i.exec(head) ?? /<meta\b[^>]*\bcharset=["']?\s*([\w.:-]+)/i.exec(head);
  return m ? m[1] : null;
}
