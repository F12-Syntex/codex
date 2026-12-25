import { BLOCK_ELEMENTS } from "@shared/pipeline/html";
import { wordRangesInNodes } from "@shared/pipeline/speech";

/** The range of word `wordIndex` in rendered text, counted like the speech text: speaker labels
 *  (`data-tts-skip`) don't count, line and block breaks do as spaces. */
export function wordRange(root: Element, wordIndex: number): Range | null {
  const nodes: (Text | null)[] = [];
  const texts: string[] = [];
  const gap = () => { nodes.push(null); texts.push("\n"); };
  const walk = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      nodes.push(n as Text);
      texts.push(n.textContent ?? "");
      return;
    }
    if (!(n instanceof Element) || n.hasAttribute("data-tts-skip")) return;
    const tag = n.tagName.toLowerCase();
    if (tag === "br") return gap();
    const block = BLOCK_ELEMENTS.has(tag);
    if (block) gap();
    n.childNodes.forEach(walk);
    if (block) gap();
  };
  root.childNodes.forEach(walk);
  const ranges = wordRangesInNodes(texts, wordIndex);
  const first = ranges[0];
  const last = ranges[ranges.length - 1];
  const a = first && nodes[first.node];
  const b = last && nodes[last.node];
  if (!a || !b) return null;
  const r = new Range();
  r.setStart(a, first.start);
  r.setEnd(b, last.end);
  return r;
}
