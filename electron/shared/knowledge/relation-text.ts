/** A connection as the model names it ("is-associated-with"), in plain words. Text that is already
 *  words keeps its hyphens. PURE. */
export function relationText(relation: string): string {
  const s = relation.trim();
  return /\s/.test(s) ? s : s.replace(/[-_]+/g, " ").trim();
}
