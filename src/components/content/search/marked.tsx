import { fold } from "@shared/library/palette";

/** `text` with the words of `query` in the accent colour. */
export function Marked({ text, query }: { text: string; query: string }) {
  const words = fold(query).split(/\s+/).filter((w) => w.length > 1);
  if (words.length === 0) return <>{text}</>;
  // `fold` keeps every character in place, so its positions fit the original.
  const flat = fold(text);
  const hit = new Array<boolean>(text.length).fill(false);
  for (const w of words) {
    for (let at = flat.indexOf(w); at !== -1; at = flat.indexOf(w, at + w.length)) hit.fill(true, at, at + w.length);
  }
  const parts: { text: string; on: boolean }[] = [];
  for (let i = 0; i < text.length; i++) {
    const last = parts.at(-1);
    if (last && last.on === hit[i]) last.text += text[i];
    else parts.push({ text: text[i], on: hit[i] });
  }
  return <>{parts.map((p, i) => (p.on ? <mark key={i} className="bg-transparent text-brand">{p.text}</mark> : <span key={i}>{p.text}</span>))}</>;
}
