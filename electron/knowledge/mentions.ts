/**
 * Deterministic name matching over book text. PURE.
 *
 * Finds which known names appear in which paragraphs without asking a model, so appearances and
 * the page-level reads (`scene.ts`) rest on the text itself:
 * - whole words, longest name first ("Kim Dokja" is never counted as "Kim");
 * - capitalised names need a capital in the text, and a name that is also an ordinary word in the
 *   chapter ("Will", "Hope") is ignored at the start of a sentence, where the capital means nothing;
 * - scripts written without spaces are matched as substrings.
 *
 * A hit keeps every entry that uses the name together with the chapter the name became known in;
 * callers pick the owner for their frontier with `ownerAt`, so a scan never has to be repeated
 * when the frontier moves.
 */

export interface KnownName {
  entryId: string;
  name: string;
  /** Chapter from which the reader knows this name. */
  since: number;
  /** The entry's display name (wins over an alias of another entry). */
  primary: boolean;
  relevance: number;
}

export interface NameHit {
  owners: readonly KnownName[];
  count: number;
}

const TOKEN_RE = /[\p{L}\p{N}]+/gu;
const UNSPACED_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u;
const ARTICLE_RE = /^the\s+(?=\S)/i;
const SENTENCE_START_RE = /(?:^|[.!?…:]["'”’)\]]*\s*|["“‘«([—–-]\s*)$/u;

interface Token {
  /** Lowercase. */
  t: string;
  upper: boolean;
  start: number;
  end: number;
}

interface Pattern {
  tokens: string[];
  /** Per token: must it be capitalised in the text? */
  upper: boolean[];
  dotted: boolean;
  owners: KnownName[];
}

function isUpper(ch: string): boolean {
  return ch !== ch.toLowerCase();
}

export function tokenizeText(text: string): Token[] {
  const out: Token[] = [];
  for (const m of text.matchAll(TOKEN_RE)) {
    out.push({ t: m[0].toLowerCase(), upper: isUpper(m[0][0]), start: m.index, end: m.index + m[0].length });
  }
  return out;
}

export class NameMatcher {
  private readonly byFirst = new Map<string, Pattern[]>();
  private readonly unspaced: { text: string; owners: KnownName[] }[] = [];

  constructor(names: readonly KnownName[]) {
    const patterns = new Map<string, Pattern>();
    const raw = new Map<string, KnownName[]>();
    for (const n of names) {
      const name = n.name.normalize("NFC").trim().replace(ARTICLE_RE, "");
      if (name.length < 2) continue;
      if (UNSPACED_RE.test(name)) {
        push(raw, name, n);
        continue;
      }
      const tokens = tokenizeText(name);
      if (tokens.length === 0) continue;
      const key = tokens.map((t) => t.t).join(" ");
      const p = patterns.get(key);
      if (p) {
        p.owners.push(n);
        p.upper = p.upper.map((u, i) => u && tokens[i].upper);
        p.dotted ||= name.includes(".");
      } else {
        patterns.set(key, { tokens: tokens.map((t) => t.t), upper: tokens.map((t) => t.upper), dotted: name.includes("."), owners: [n] });
      }
    }
    for (const p of patterns.values()) push(this.byFirst, p.tokens[0], p);
    for (const list of this.byFirst.values()) list.sort((a, b) => b.tokens.length - a.tokens.length);
    for (const [text, owners] of raw) this.unspaced.push({ text, owners });
    this.unspaced.sort((a, b) => b.text.length - a.text.length);
  }

  /** Hits per paragraph, in the order given. */
  scan(paras: readonly string[]): NameHit[][] {
    const texts = paras.map((p) => p.normalize("NFC"));
    const tokenized = texts.map(tokenizeText);
    // Words the chapter also uses uncapitalised: a sentence-initial capital proves nothing there.
    const common = new Set<string>();
    for (const toks of tokenized) for (const t of toks) if (!t.upper) common.add(t.t);
    return texts.map((text, i) => this.scanOne(text, tokenized[i], common));
  }

  private scanOne(text: string, toks: Token[], common: Set<string>): NameHit[] {
    const hits = new Map<readonly KnownName[], number>();
    for (let i = 0; i < toks.length; ) {
      const p = this.byFirst.get(toks[i].t)?.find((c) => matches(c, text, toks, i, common));
      if (p) {
        hits.set(p.owners, (hits.get(p.owners) ?? 0) + 1);
        i += p.tokens.length;
      } else {
        i++;
      }
    }
    if (this.unspaced.length && UNSPACED_RE.test(text)) {
      let rest = text;
      for (const u of this.unspaced) {
        const parts = rest.split(u.text);
        if (parts.length === 1) continue;
        hits.set(u.owners, parts.length - 1);
        rest = parts.join("\u0000"); // longer names consume their text
      }
    }
    return [...hits].map(([owners, count]) => ({ owners, count }));
  }
}

function matches(p: Pattern, text: string, toks: Token[], i: number, common: Set<string>): boolean {
  if (i + p.tokens.length > toks.length) return false;
  for (let k = 0; k < p.tokens.length; k++) {
    const tok = toks[i + k];
    if (tok.t !== p.tokens[k] || (p.upper[k] && !tok.upper)) return false;
    if (k > 0) {
      const gap = text.slice(toks[i + k - 1].end, tok.start);
      if (!/^[\s\-‐‑'’]{1,3}$/.test(gap) && !(p.dotted && /^\.\s?$/.test(gap))) return false;
    }
  }
  if (p.tokens.length === 1 && p.upper[0] && common.has(p.tokens[0])) {
    return !SENTENCE_START_RE.test(text.slice(Math.max(0, toks[i].start - 6), toks[i].start));
  }
  return true;
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V): void {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

/**
 * Who a name refers to for a reader who knows names up to `maxChapter`: a display name beats an
 * alias, then the stronger alias. Null when unknown there or still ambiguous.
 */
export function ownerAt(owners: readonly KnownName[], maxChapter: number): KnownName | null {
  let best: KnownName | null = null;
  let tied = false;
  for (const o of owners) {
    if (o.since > maxChapter) continue;
    const d = best ? rank(o) - rank(best) : 1;
    if (d > 0) {
      best = o;
      tied = false;
    } else if (d === 0 && best && o.entryId !== best.entryId) {
      tied = true;
    }
  }
  return tied ? null : best;
}

const rank = (n: KnownName) => (n.primary ? 100 : 0) + n.relevance;

// ── Quotes ──────────────────────────────────────────────────────────────────

const normalizeQuote = (s: string) => (s.normalize("NFKC").toLowerCase().match(TOKEN_RE) ?? []).join(" ");

/** Locates verbatim quotes in a chapter (case, punctuation and spacing are ignored). */
export class QuoteLocator {
  private readonly text: string;
  private readonly starts: number[] = [];

  constructor(paras: readonly string[]) {
    let text = " ";
    for (const p of paras) {
      this.starts.push(text.length);
      const n = normalizeQuote(p);
      if (n) text += `${n} `;
    }
    this.text = text;
  }

  /** Index of the paragraph where the quote starts at or after paragraph `from`, or -1. Falls
   *  back to its opening words, which models copy more faithfully than the rest. */
  find(quote: string, from = 0): number {
    const q = normalizeQuote(quote);
    if (!q) return -1;
    const start = Math.max(0, (this.starts[from] ?? 0) - 1);
    let at = this.text.indexOf(` ${q} `, start);
    if (at === -1) {
      const words = q.split(" ");
      if (words.length > 6) at = this.text.indexOf(` ${words.slice(0, 6).join(" ")} `, start);
    }
    if (at === -1) return -1;
    let lo = 0;
    let hi = this.starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.starts[mid] <= at + 1) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }
}
