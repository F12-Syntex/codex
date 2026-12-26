/** Finds the names of wiki entries in a text, quickly enough for a wiki with thousands of them. */

const EDGE = /[\s,.\-—()"'“”‘’;:!?/[\]]/;

export interface NameSegment { text: string; id: string | null }

/** Names by their first two letters, so a word in the text is only compared with a few. */
export type NameIndex = ReadonlyMap<string, readonly { id: string; name: string; rank: number }[]>;

export function indexNames(entries: Iterable<{ id: string; name: string }>): NameIndex {
  const index = new Map<string, { id: string; name: string; rank: number }[]>();
  let rank = 0;
  for (const e of entries) {
    const name = e.name.toLowerCase();
    if (name.length < 2) continue;
    const key = name.slice(0, 2);
    const own = { id: e.id, name, rank: rank++ };
    const list = index.get(key);
    if (list) list.push(own);
    else index.set(key, [own]);
  }
  return index;
}

/** The text in pieces, each a name (`id`) or what is between them. Longest names win: "Kim Dokja" is
 *  never linked as "Kim". `self` is left as plain text. */
export function linkNames(text: string, index: NameIndex, self?: string): NameSegment[] {
  const lower = text.toLowerCase();
  const found: { start: number; end: number; id: string; rank: number }[] = [];
  for (let at = 0; at < lower.length - 1; at++) {
    if (at > 0 && !EDGE.test(text[at - 1])) continue;
    for (const e of index.get(lower.slice(at, at + 2)) ?? []) {
      const end = at + e.name.length;
      if (e.id !== self && lower.startsWith(e.name, at) && (end >= text.length || EDGE.test(text[end]))) found.push({ start: at, end, id: e.id, rank: e.rank });
    }
  }
  found.sort((a, b) => (b.end - b.start) - (a.end - a.start) || a.rank - b.rank || a.start - b.start);
  const hits: typeof found = [];
  for (const f of found) if (!hits.some((h) => f.start < h.end && h.start < f.end)) hits.push(f);
  hits.sort((a, b) => a.start - b.start);
  const out: NameSegment[] = [];
  let cursor = 0;
  for (const h of hits) {
    if (h.start > cursor) out.push({ text: text.slice(cursor, h.start), id: null });
    out.push({ text: text.slice(h.start, h.end), id: h.id });
    cursor = h.end;
  }
  if (cursor < text.length) out.push({ text: text.slice(cursor), id: null });
  return out;
}
