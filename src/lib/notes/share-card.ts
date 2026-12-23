/**
 * Share cards: a passage, its book and author on a paper, drawn to a canvas (4:5, 1200 × 1500).
 * The papers are fixed images, not app chrome, so their colours are literal like the reader
 * papers in `src/app/reader/lib/constants.ts` (conventions §1).
 */

import { fitText, stripOuterQuotes, type Measure } from "@shared/notes/card-layout";
import type { HighlightColor } from "@shared/notes/types";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 1500;

export const CARD_STYLES = [
  { id: "paper", label: "Paper" },
  { id: "marker", label: "Marker" },
  { id: "night", label: "Night" },
  { id: "ink", label: "Ink" },
] as const;
export type CardStyle = (typeof CARD_STYLES)[number]["id"];

export interface CardContent {
  text: string;
  bookTitle: string;
  author: string;
  color?: HighlightColor;
}

/** Marker band and deep "Ink" gradient per highlight colour. */
const PALETTE: Record<HighlightColor, { band: string; deep: [string, string] }> = {
  yellow: { band: "#ffe27a", deep: ["#6b4a12", "#2c1d08"] },
  green: { band: "#b5e8b0", deep: ["#1f5a42", "#0c261d"] },
  blue: { band: "#b3d7ff", deep: ["#234a86", "#0e1c3a"] },
  pink: { band: "#ffc2d1", deep: ["#8a2c4c", "#38101f"] },
  purple: { band: "#dcc6f7", deep: ["#553085", "#201036"] },
};

interface Paper { ink: string; soft: string; mark: string; rule: string; grain: number }
const PAPERS: Record<CardStyle, Paper> = {
  paper: { ink: "#33281c", soft: "#7a6751", mark: "#b08a57", rule: "#33281c26", grain: 0.05 },
  marker: { ink: "#1f1f22", soft: "#6a6a72", mark: "#1f1f22", rule: "#1f1f221f", grain: 0.025 },
  night: { ink: "#f3efe6", soft: "#a7a196", mark: "#d9b57a", rule: "#f3efe626", grain: 0.05 },
  ink: { ink: "#ffffff", soft: "#ffffffbf", mark: "#ffffff8c", rule: "#ffffff33", grain: 0.05 },
};

function background(ctx: CanvasRenderingContext2D, style: CardStyle, color: HighlightColor): void {
  const [w, h] = [CARD_WIDTH, CARD_HEIGHT];
  const linear = (a: string, b: string) => {
    const g = ctx.createLinearGradient(0, 0, w * 0.4, h);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    return g;
  };
  ctx.fillStyle = style === "paper" ? linear("#f8f1e0", "#eee1c6")
    : style === "marker" ? linear("#ffffff", "#f5f4f0")
      : style === "night" ? linear("#1d1c21", "#0d0d10")
        : linear(...PALETTE[color].deep);
  ctx.fillRect(0, 0, w, h);
  if (style === "night" || style === "ink") {
    const glow = ctx.createRadialGradient(w * 0.85, 0, 0, w * 0.85, 0, h * 0.8);
    glow.addColorStop(0, style === "night" ? "rgb(217 181 122 / 0.16)" : "rgb(255 255 255 / 0.16)");
    glow.addColorStop(1, "rgb(255 255 255 / 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }
}

/** Fine paper grain from a fixed seed, so a card is the same every time it is drawn. */
function grain(ctx: CanvasRenderingContext2D, alpha: number): void {
  const size = 200;
  const tile = document.createElement("canvas");
  tile.width = tile.height = size;
  const t = tile.getContext("2d");
  if (!t) return;
  const data = t.createImageData(size, size);
  let seed = 7;
  for (let i = 0; i < data.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const v = seed % 256;
    data.data[i] = data.data[i + 1] = data.data[i + 2] = v;
    data.data[i + 3] = Math.round(255 * alpha);
  }
  t.putImageData(data, 0, 0);
  const pattern = ctx.createPattern(tile, "repeat");
  if (!pattern) return;
  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, CARD_WIDTH, CARD_HEIGHT);
  ctx.restore();
}

/** Returns true when the passage was too long and had to be cut. */
export async function drawShareCard(canvas: HTMLCanvasElement, content: CardContent, style: CardStyle): Promise<boolean> {
  const serif = getComputedStyle(document.documentElement).getPropertyValue("--font-serif").trim();
  const family = `${serif ? `${serif}, ` : ""}Georgia, serif`;
  const text = stripOuterQuotes(content.text);
  const title = content.bookTitle.trim();
  const author = content.author.trim();
  const face = (size: number, weight = 400, italic = false) => `${italic ? "italic " : ""}${weight} ${size}px ${family}`;
  // Canvas text doesn't wait for web fonts: load the faces (and the glyphs) this card uses first.
  await Promise.all([
    document.fonts.load(face(60), text || "a"),
    document.fonts.load(face(40, 600), `“${title}`),
    document.fonts.load(face(34, 400, true), author || "a"),
  ]).catch(() => undefined);

  canvas.width = CARD_WIDTH;
  canvas.height = CARD_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas is unavailable");
  const paper = PAPERS[style];
  const color = content.color ?? "yellow";
  background(ctx, style, color);

  const margin = 120;
  const width = CARD_WIDTH - margin * 2;
  ctx.textBaseline = "alphabetic";

  // Attribution, bottom up.
  const measureWith = (font: string): Measure => (s) => { ctx.font = font; return ctx.measureText(s).width; };
  const titleFit = fitText(title || "Untitled", { width, height: 110, sizes: [40, 36], lineHeight: 1.25, measureAt: (s) => measureWith(face(s, 600)) });
  const titleHeight = titleFit.lines.length * titleFit.size * 1.25;
  const footTop = CARD_HEIGHT - margin - titleHeight - (author ? 50 : 0);
  ctx.fillStyle = paper.rule;
  ctx.fillRect(margin, footTop - 44, 96, 3);
  ctx.fillStyle = paper.ink;
  ctx.font = face(titleFit.size, 600);
  titleFit.lines.forEach((l, i) => ctx.fillText(l, margin, footTop + titleFit.size + i * titleFit.size * 1.25));
  if (author) {
    ctx.fillStyle = paper.soft;
    const name = fitText(author, { width, height: 44, sizes: [34], lineHeight: 1.25, measureAt: (s) => measureWith(face(s, 400, true)) });
    ctx.font = face(34, 400, true);
    ctx.fillText(name.lines[0], margin, footTop + titleHeight + 42);
  }

  // Passage: the largest size that fits between the mark and the attribution, centred there.
  const markBottom = margin + 130;
  const box = { top: markBottom + 30, bottom: footTop - 110 };
  const lineHeight = style === "marker" ? 1.5 : 1.36;
  const fit = fitText(text, {
    width, height: box.bottom - box.top, lineHeight,
    sizes: [92, 84, 76, 70, 64, 58, 52, 46, 42, 38, 34, 30],
    measureAt: (s) => measureWith(face(s)),
  });
  const step = fit.size * lineHeight;
  const top = box.top + Math.max(0, (box.bottom - box.top - fit.lines.length * step) * 0.4);

  ctx.fillStyle = paper.mark;
  ctx.font = face(260, 600);
  ctx.fillText("“", margin - 14, top + 70);

  ctx.font = face(fit.size);
  fit.lines.forEach((line, i) => {
    const y = top + 30 + i * step + step * 0.5;
    if (style === "marker") {
      const w = ctx.measureText(line).width;
      ctx.fillStyle = PALETTE[color].band;
      ctx.beginPath();
      ctx.roundRect(margin - 14, y - fit.size * 0.62, w + 28, fit.size * 1.24, 10);
      ctx.fill();
    }
    ctx.fillStyle = paper.ink;
    ctx.fillText(line, margin, y + fit.size * 0.32);
  });

  if (style === "paper") {
    ctx.strokeStyle = paper.rule;
    ctx.lineWidth = 2;
    ctx.strokeRect(48, 48, CARD_WIDTH - 96, CARD_HEIGHT - 96);
    ctx.strokeRect(58, 58, CARD_WIDTH - 116, CARD_HEIGHT - 116);
  }
  grain(ctx, paper.grain);
  return fit.truncated;
}

export async function canvasPng(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("The card could not be rendered");
  return new Uint8Array(await blob.arrayBuffer());
}
