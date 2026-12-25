"use client";

/**
 * The colour a cover lends to the page around it (hero, reader sleeve, search result): the most
 * present saturated hue of the picture. Set it as `--book` on an element with `data-book` and use
 * `book-plane` / `bg-book`. Worked out once per cover and remembered.
 */

import { useEffect, useState } from "react";

const KEY = "codex:book-colors-2";
const MAX = 2000;
let cache: Map<string, string> | null = null;
const pending = new Map<string, Promise<string | null>>();

function load(): Map<string, string> {
  if (cache) return cache;
  try {
    cache = new Map(JSON.parse(localStorage.getItem(KEY) ?? "[]") as [string, string][]);
  } catch {
    cache = new Map();
  }
  return cache;
}

/** Inline covers would fill the store: a short stand-in is enough to tell them apart. */
const idOf = (cover: string) => (cover.length > 200 ? `${cover.length}:${cover.slice(-64)}` : cover);

function dominant(data: Uint8ClampedArray): string | null {
  const bins = new Map<number, { w: number; r: number; g: number; b: number }>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 200) continue;
    const [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const sat = max === 0 ? 0 : (max - min) / max;
    // Greys, near-black and paper white say nothing about a book; they only count when nothing else does.
    const w = 0.01 + sat ** 3 * (max / 255);
    const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
    const bin = bins.get(key) ?? { w: 0, r: 0, g: 0, b: 0 };
    bin.w += w; bin.r += r * w; bin.g += g * w; bin.b += b * w;
    bins.set(key, bin);
  }
  let best: { w: number; r: number; g: number; b: number } | null = null;
  for (const bin of bins.values()) if (!best || bin.w > best.w) best = bin;
  if (!best) return null;
  const hex = (n: number) => Math.round(n / best.w).toString(16).padStart(2, "0");
  return `#${hex(best.r)}${hex(best.g)}${hex(best.b)}`;
}

function work(cover: string): Promise<string | null> {
  const id = idOf(cover);
  const running = pending.get(id);
  if (running) return running;
  const job = new Promise<string | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const c = document.createElement("canvas");
        c.width = 40;
        c.height = 60;
        const ctx = c.getContext("2d", { willReadFrequently: true })!;
        ctx.drawImage(img, 0, 0, 40, 60);
        resolve(dominant(ctx.getImageData(0, 0, 40, 60).data));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = cover;
  }).then((color) => {
    pending.delete(id);
    if (color) {
      const map = load();
      map.set(id, color);
      try {
        localStorage.setItem(KEY, JSON.stringify([...map].slice(-MAX)));
      } catch { /* storage full: worked out again next time */ }
    }
    return color;
  });
  pending.set(id, job);
  return job;
}

/** The cover's colour, or undefined until it is known (the accent stands in). */
export function useBookColor(cover: string | null | undefined): string | undefined {
  const [found, setFound] = useState<{ cover: string; color: string | null } | null>(null);
  useEffect(() => {
    if (!cover) return;
    let alive = true;
    const known = load().get(idOf(cover));
    void (known ? Promise.resolve(known) : work(cover)).then((color) => alive && setFound({ cover, color }));
    return () => { alive = false; };
  }, [cover]);
  return found && found.cover === cover ? found.color ?? undefined : undefined;
}

/** Spread on the element that takes the book's colour. */
export function bookPlane(color: string | undefined): { "data-book": string; style: React.CSSProperties } {
  return { "data-book": "", style: color ? ({ "--book": color } as React.CSSProperties) : {} };
}
