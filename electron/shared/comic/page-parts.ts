/** How a page image is cut and scaled before a model reads it. PURE. */

export interface PagePart { x: number; y: number; width: number; height: number }

/** Longest side sent: enough for small lettering, without paying for print resolution. */
export const PART_MAX_SIDE = 1600;
const MAX_PARTS = 8;
const OVERLAP = 0.08;

/** A normal page is one part. A webtoon page is cut into overlapping parts about twice as tall as wide. */
export function pageParts(width: number, height: number): PagePart[] {
  if (!(width > 0) || !(height > 0)) return [];
  if (height <= width * 2.4) return [{ x: 0, y: 0, width, height }];
  const n = Math.min(MAX_PARTS, Math.ceil(height / (width * 2)));
  const tall = height / n;
  const extra = Math.round(tall * OVERLAP);
  return Array.from({ length: n }, (_, i) => {
    const y = Math.max(0, Math.round(i * tall) - (i ? extra : 0));
    return { x: 0, y, width, height: Math.min(height, Math.round((i + 1) * tall)) - y };
  });
}

/** Factor (≤ 1) that brings a part within `PART_MAX_SIDE`. */
export const partScale = (p: PagePart): number => Math.min(1, PART_MAX_SIDE / Math.max(p.width, p.height));
