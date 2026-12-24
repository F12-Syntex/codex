/**
 * Dev-only generator for the free premium-voice previews shipped in `public/voice-previews/`.
 *
 * Run once per catalog refresh (it spends real OpenRouter credit, logged like any premium read):
 *   yarn voice-previews [--limit=N] [--only=text]
 *
 * - One clip per exact model + voice, using a short line in the voice's language.
 * - Resumable: clips already on disk are kept and never paid for again.
 * - Clips are re-encoded to small mono mp3 when ffmpeg is on PATH (raw provider mp3 otherwise).
 *
 * No `electron` import: the PaidVoices instance and the transcoder are injected (testable under node --test).
 */

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { paidVoiceId } from "../shared/tts/voices";
import {
  VOICE_PREVIEW_MANIFEST, previewFileName, previewKey, previewSampleText, type VoicePreviewManifest,
} from "../shared/tts/previews";
import type { PaidVoices } from "./paid-voices";

export type Transcode = (input: Buffer) => Promise<Buffer>;

export interface GeneratePreviewsOptions {
  paidVoices: PaidVoices;
  outDir: string;
  /** Re-encode a provider mp3; omit to keep it as is. */
  transcode?: Transcode;
  /** Only voices whose `model|voice` contains this text. */
  only?: string;
  /** Stop after this many new (paid) clips. */
  limit?: number;
  concurrency?: number;
  log?: (line: string) => void;
}

export interface GeneratePreviewsResult {
  total: number;
  created: number;
  skipped: number;
  failed: { key: string; error: string }[];
  costUsd: number;
  bytes: number;
}

/** Errors every later call would hit too: stop instead of failing 800 times. */
const FATAL_CODES = new Set(["budget_exceeded", "no_api_key", "auth"]);

/** ffmpeg → mono 40 kbps mp3 (a 4 s line is ~20 KB). */
export function ffmpegTranscoder(bin = process.env.FFMPEG_PATH || "ffmpeg"): Transcode {
  return (input) =>
    new Promise((resolve, reject) => {
      const p = spawn(bin, ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-ac", "1", "-ar", "24000", "-b:a", "40k", "-f", "mp3", "pipe:1"]);
      const out: Buffer[] = [];
      let err = "";
      p.stdout.on("data", (d: Buffer) => out.push(d));
      p.stderr.on("data", (d: Buffer) => { err += d.toString(); });
      p.on("error", reject);
      p.on("close", (code) => (code === 0 && out.length ? resolve(Buffer.concat(out)) : reject(new Error(`ffmpeg exited ${code}: ${err.trim()}`))));
      p.stdin.on("error", () => { /* ffmpeg may close early; the exit code reports it */ });
      p.stdin.end(input);
    });
}

/** True when `ffmpeg -version` runs. */
export function hasFfmpeg(bin = process.env.FFMPEG_PATH || "ffmpeg"): Promise<boolean> {
  return new Promise((resolve) => {
    const p = spawn(bin, ["-version"]);
    p.on("error", () => resolve(false));
    p.on("close", (code) => resolve(code === 0));
  });
}

function readManifest(file: string): VoicePreviewManifest {
  try {
    const m = JSON.parse(fs.readFileSync(file, "utf8")) as VoicePreviewManifest;
    if (m && m.clips && typeof m.clips === "object") return { version: 1, generatedAt: m.generatedAt ?? "", clips: { ...m.clips } };
  } catch { /* first run */ }
  return { version: 1, generatedAt: "", clips: {} };
}

export async function generateVoicePreviews(opts: GeneratePreviewsOptions): Promise<GeneratePreviewsResult> {
  const log = opts.log ?? (() => {});
  const catalog = await opts.paidVoices.catalog(true);
  if (!catalog.keys.openrouter) throw new Error("No OpenRouter key found in this profile's settings (Settings → Intelligence).");
  const models = catalog.models.filter((m) => m.service === "openrouter");
  if (!models.length) throw new Error("OpenRouter's speech catalog is empty or unreachable.");

  fs.mkdirSync(opts.outDir, { recursive: true });
  const manifestPath = path.join(opts.outDir, VOICE_PREVIEW_MANIFEST);
  const manifest = readManifest(manifestPath);

  const jobs = models
    .flatMap((m) => m.voices.map((voice) => ({ model: m.id, voice, usdPerChar: m.usdPerChar })))
    .filter((j) => !opts.only || previewKey(j.model, j.voice).includes(opts.only));

  const result: GeneratePreviewsResult = { total: jobs.length, created: 0, skipped: 0, failed: [], costUsd: 0, bytes: 0 };
  const todo: typeof jobs = [];
  for (const j of jobs) {
    const file = previewFileName(j.model, j.voice);
    const full = path.join(opts.outDir, file);
    if (fs.existsSync(full)) {
      manifest.clips[previewKey(j.model, j.voice)] = file;
      result.skipped++;
      result.bytes += fs.statSync(full).size;
    } else {
      todo.push(j);
    }
  }
  const queue = opts.limit != null ? todo.slice(0, opts.limit) : todo;
  const estimate = queue.reduce((s, j) => s + previewSampleText(j.model, j.voice).length * j.usdPerChar, 0);
  log(`${jobs.length} voices · ${result.skipped} already have clips · generating ${queue.length} (≈$${estimate.toFixed(3)})`);

  const save = () => {
    manifest.generatedAt = new Date().toISOString();
    const clips = Object.fromEntries(Object.entries(manifest.clips).sort(([a], [b]) => a.localeCompare(b)));
    fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, clips }, null, 2) + "\n");
  };

  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      const j = queue[next++];
      const key = previewKey(j.model, j.voice);
      try {
        const r = await opts.paidVoices.synthesize(paidVoiceId("openrouter", j.model, j.voice), previewSampleText(j.model, j.voice));
        let audio: Buffer = Buffer.from(r.audio, "base64");
        if (opts.transcode) {
          try {
            audio = await opts.transcode(audio);
          } catch (err) {
            log(`  ! ${key}: transcode failed, keeping provider mp3 (${err instanceof Error ? err.message : err})`);
          }
        }
        const file = previewFileName(j.model, j.voice);
        fs.writeFileSync(path.join(opts.outDir, file), audio);
        manifest.clips[key] = file;
        result.created++;
        result.costUsd += r.costUsd;
        result.bytes += audio.length;
        log(`  ✓ ${key} (${(audio.length / 1024).toFixed(0)} KB)`);
        if (result.created % 25 === 0) save();
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        result.failed.push({ key, error: msg });
        log(`  ✗ ${key}: ${msg}`);
        if (FATAL_CODES.has((err as { code?: string })?.code ?? "")) next = queue.length;
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, opts.concurrency ?? 3) }, worker));

  // Drop clips for voices OpenRouter no longer lists (only on a full, unfiltered run).
  if (!opts.only) {
    const live = new Set(jobs.map((j) => previewKey(j.model, j.voice)));
    for (const key of Object.keys(manifest.clips)) if (!live.has(key)) delete manifest.clips[key];
  }
  save();
  return result;
}
