/**
 * How far a voice has got in a paragraph, between words too. Word timings say when each word starts;
 * in between the place moves on evenly, so a playhead drawn from it glides instead of stepping.
 */

export interface PlaceMark {
  /** Time in the clip. */
  ms: number;
  /** Characters into the paragraph. */
  at: number;
}

/**
 * Marks from word times. `token` indexes `tokens` (-1 = no word); both ends of the clip are marks
 * too. Places never go back, also where a voice reports its words out of order.
 */
export function placeMarks(
  spans: readonly { start: number; end: number; token: number }[],
  tokens: readonly { start: number }[],
  from: number,
  to: number,
): PlaceMark[] {
  const marks: PlaceMark[] = [{ ms: 0, at: from }];
  let last = marks[0];
  let end = 0;
  for (const s of spans) {
    end = Math.max(end, s.end);
    const t = tokens[s.token];
    if (!t || s.start <= last.ms) continue;
    last = { ms: s.start, at: Math.min(to, Math.max(last.at, t.start)) };
    marks.push(last);
  }
  if (end > last.ms) marks.push({ ms: end, at: to });
  return marks;
}

/** Characters into the paragraph at `ms`. */
export function placeAt(marks: readonly PlaceMark[], ms: number): number {
  if (marks.length === 0) return 0;
  let lo = 0;
  let hi = marks.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (marks[mid].ms <= ms) lo = mid;
    else hi = mid - 1;
  }
  const a = marks[lo];
  const b = marks[lo + 1];
  if (!b || ms <= a.ms) return a.at;
  return a.at + ((ms - a.ms) / (b.ms - a.ms)) * (b.at - a.at);
}
