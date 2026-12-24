/**
 * Words per chapter of every book measured so far. Opening a book's text to count it is slow, so
 * the counts are remembered between visits.
 */

const KEY = "codex:chapter-words";
const MAX = 400;
let cache: Map<string, number[]> | null = null;

function all(): Map<string, number[]> {
  if (cache) return cache;
  try {
    cache = new Map(JSON.parse(localStorage.getItem(KEY) ?? "[]") as [string, number[]][]);
  } catch {
    cache = new Map();
  }
  return cache;
}

export const knownWords = (filePath: string): number[] | undefined => all().get(filePath);

export function rememberWords(filePath: string, words: number[]): void {
  const map = all();
  map.delete(filePath);
  map.set(filePath, words);
  try {
    localStorage.setItem(KEY, JSON.stringify([...map].slice(-MAX)));
  } catch { /* storage full: counted again next time */ }
}
