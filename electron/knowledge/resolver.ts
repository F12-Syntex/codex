/**
 * Entity resolution (owner: WS-B). PURE: moved from `src/lib/ai-wiki.ts` (EntityResolver).
 *
 * Multi-signal matching to stop the model creating duplicates: exact id, exact name/alias,
 * the new entry's aliases, one shared word (type-aware: "Kim" → "Kim Soyoung"), and fuzzy
 * (Levenshtein ≤ 15% of the longer string, same type only). Matches below score 50 are ignored.
 *
 * Merging two different people is worse than a duplicate, which can still be merged later, so:
 * - a shared word only counts when it points at exactly one entry;
 * - a family name shared by two full names ("Kim Soyoung" / "Kim Dokja") is not a match;
 * - names that differ in a number ("Floor 11" / "Floor 12") are never fuzzy matches.
 */

export interface ResolverEntry {
  id: string;
  name: string;
  type: string;
  significance: number;
}

export interface ResolverAlias {
  entry_id: string;
  alias: string;
  relevance: number;
}

export interface ResolveMatch {
  id: string;
  score: number;
  reason: "exact-id" | "exact-name" | "alias-match" | "substring-match" | "fuzzy-match";
}

/** Auto-merge threshold. */
export const RESOLVE_THRESHOLD = 50;
const FUZZY_MIN_LEN = 6;

/** Forms of address that say nothing about which person is meant ("Prince Kael" is "Kael"). */
const TITLES = new Set([
  "mr", "mrs", "ms", "miss", "dr", "sir", "madam", "lady", "lord", "king", "queen", "prince", "princess", "duke", "duchess",
  "count", "countess", "baron", "baroness", "emperor", "empress", "captain", "commander", "general", "colonel", "major",
  "lieutenant", "sergeant", "professor", "master", "mistress", "elder", "young", "old", "brother", "sister", "father",
  "mother", "uncle", "aunt", "saint", "the",
]);

const norm = (s: string) => s.toLowerCase().trim();
const wordsOf = (s: string) => norm(s).split(/\s+/).filter((w) => w.length >= 2);
const digitsOf = (s: string) => (s.match(/\d+/g) ?? []).join(" ");

function telling(name: string, type: string): string[] {
  const words = wordsOf(name);
  const rest = words.filter((w) => (type === "character" ? !TITLES.has(w.replace(/\.$/, "")) : w !== "the"));
  return rest.length ? rest : words;
}

export class EntityResolver {
  private entries = new Map<string, ResolverEntry>();
  /** lowercase id (own, or proposed by the model and remapped) → entry id */
  private idIndex = new Map<string, string>();
  /** lowercase name/alias → entries using it */
  private nameIndex = new Map<string, Set<string>>();

  constructor(entries: readonly ResolverEntry[], aliases: readonly ResolverAlias[]) {
    for (const e of entries) {
      this.entries.set(e.id, { id: e.id, name: e.name, type: e.type, significance: e.significance });
      this.addName(e.name, e.id);
      this.idIndex.set(e.id.toLowerCase(), e.id);
    }
    for (const a of aliases) {
      if (a.relevance >= 2 && this.entries.has(a.entry_id)) this.addName(a.alias, a.entry_id);
    }
  }

  private addName(name: string, id: string): void {
    const key = norm(name);
    const set = this.nameIndex.get(key);
    if (set) set.add(id);
    else this.nameIndex.set(key, new Set([id]));
  }

  /** The entry a name belongs to: same type first, then the more significant one. */
  private byName(key: string, type?: string): ResolverEntry | undefined {
    let best: ResolverEntry | undefined;
    const score = (e: ResolverEntry) => (e.type === type ? 10 : 0) + (norm(e.name) === key ? 5 : 0) + e.significance;
    for (const id of this.nameIndex.get(key) ?? []) {
      const e = this.entries.get(id);
      if (e && (!best || score(e) > score(best))) best = e;
    }
    return best;
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  /** Register an entry created (or remapped) in this run, so later references resolve to it.
   *  `id` may be a model-proposed id that was remapped onto `canonicalId`. */
  register(id: string, name: string, type: string, aliases: readonly string[], canonicalId: string = id): void {
    if (!this.entries.has(canonicalId)) this.entries.set(canonicalId, { id: canonicalId, name, type, significance: 1 });
    this.addName(name, canonicalId);
    this.idIndex.set(id.toLowerCase(), canonicalId);
    for (const alias of aliases) if (alias.trim().length >= 2) this.addName(alias, canonicalId);
  }

  /** Forget an id (e.g. merged away) and point its keys at `intoId`. */
  remap(fromId: string, intoId: string): void {
    this.entries.delete(fromId);
    for (const [k, v] of this.idIndex) if (v === fromId) this.idIndex.set(k, intoId);
    for (const set of this.nameIndex.values()) if (set.delete(fromId)) set.add(intoId);
    this.idIndex.set(fromId.toLowerCase(), intoId);
  }

  /** Look up an id directly (exact, remapped, or a name used where an id was expected). */
  lookupId(id: string): string | undefined {
    if (this.entries.has(id)) return id;
    return this.idIndex.get(id.toLowerCase()) ?? this.byName(norm(id))?.id;
  }

  /** Entries of `type` that share one telling word with `name`, when their full names agree. */
  private sharingWord(name: string, type: string): Set<string> {
    const words = telling(name, type);
    const out = new Set<string>();
    for (const [key, ids] of this.nameIndex) {
      const keyWords = telling(key, type);
      const single = words.length === 1 ? words[0] : keyWords.length === 1 ? keyWords[0] : null;
      if (!single || /^\d+$/.test(single) || !words.includes(single) || !keyWords.includes(single)) continue;
      for (const id of ids) {
        const e = this.entries.get(id);
        if (!e || e.type !== type) continue;
        // Matched through a one-word alias: the full names must not contradict each other.
        const full = telling(e.name, type);
        if (words.length > 1 && full.length > 1 && !full.every((w) => words.includes(w)) && !words.every((w) => full.includes(w))) continue;
        out.add(id);
      }
    }
    return out;
  }

  /** A shared one-word alias ("Kim") proves nothing when the full names disagree. */
  private aliasScore(e: ResolverEntry, name: string, aliasKey: string, type: string): number {
    if (e.type !== type) return 45;
    if (wordsOf(aliasKey).length === 1) {
      const a = telling(name, type);
      const b = telling(e.name, type);
      if (a.length > 1 && b.length > 1 && a.includes(aliasKey) && b.includes(aliasKey)) return a.every((w) => b.includes(w)) || b.every((w) => a.includes(w)) ? 85 : 0;
    }
    return 85;
  }

  /** Resolve a name+type to an existing entry, or null. */
  resolve(name: string, type: string, aliases?: readonly string[]): ResolveMatch | null {
    const normalized = norm(name);
    if (!normalized) return null;

    if (this.entries.has(name)) return { id: name, score: 100, reason: "exact-id" };

    const candidates: ResolveMatch[] = [];

    // Exact name/alias match (case-insensitive); type-aware confidence.
    const exact = this.byName(normalized, type);
    if (exact) candidates.push({ id: exact.id, score: exact.type === type ? 95 : 55, reason: "exact-name" });

    // The new entry's own aliases against existing names/aliases.
    for (const alias of aliases ?? []) {
      const key = norm(alias);
      if (key.length < 2) continue;
      const e = this.byName(key, type);
      if (e && e !== exact) candidates.push({ id: e.id, score: this.aliasScore(e, name, key, type), reason: "alias-match" });
    }

    if (!candidates.some((c) => c.score >= 70)) {
      const shared = this.sharingWord(name, type);
      if (shared.size === 1) candidates.push({ id: [...shared][0], score: 70, reason: "substring-match" });
    }

    // Fuzzy (same type): spelling variants of names ≥ 6 chars ("Soyoung" / "Soyeong"),
    // Levenshtein ≤ max(1, 15% of the longer string). Short names stay excluded because one
    // letter there is usually a different name ("Mira" / "Mila").
    if (normalized.length >= FUZZY_MIN_LEN) {
      const seen = new Set(candidates.map((c) => c.id));
      const digits = digitsOf(normalized);
      for (const [key, ids] of this.nameIndex) {
        if (key.length < FUZZY_MIN_LEN || digitsOf(key) !== digits) continue;
        const maxLen = Math.max(normalized.length, key.length);
        const allowed = Math.max(1, Math.floor(maxLen * 0.15));
        if (Math.abs(normalized.length - key.length) > allowed) continue;
        if (![...ids].some((id) => !seen.has(id) && this.entries.get(id)?.type === type)) continue;
        const dist = levenshtein(normalized, key);
        if (dist > allowed) continue;
        for (const id of ids) {
          if (seen.has(id) || this.entries.get(id)?.type !== type) continue;
          candidates.push({ id, score: Math.round(85 * (1 - dist / maxLen)), reason: "fuzzy-match" });
          seen.add(id);
        }
      }
    }

    if (candidates.length === 0) return null;
    candidates.sort((a, b) => b.score - a.score);
    return candidates[0].score >= RESOLVE_THRESHOLD ? candidates[0] : null;
  }
}

export function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  let prev = Array.from({ length: n + 1 }, (_, i) => i);
  let curr = new Array<number>(n + 1);
  for (let i = 1; i <= m; i++) {
    curr[0] = i;
    for (let j = 1; j <= n; j++) {
      curr[j] = a[i - 1] === b[j - 1] ? prev[j - 1] : 1 + Math.min(prev[j], curr[j - 1], prev[j - 1]);
    }
    [prev, curr] = [curr, prev];
  }
  return prev[n];
}
