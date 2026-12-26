/**
 * Free voice previews: clip names, sample language, and the resumable generator (stubbed PaidVoices).
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { previewFileName, previewLanguage, previewSampleText, previewKey } from "./shared/tts/previews";
import { generateVoicePreviews } from "./tts/voice-previews";
import type { PaidVoices } from "./tts/paid-voices";
import { parsePaidVoice, type PaidVoiceModel } from "./shared/tts/voices";
import { AIError } from "./ai/errors";

test("clip file names are Windows-safe and unique per model + voice", () => {
  const a = previewFileName("microsoft/mai-voice-2.1", "en-US-Harper:MAI-Voice-2.1");
  const b = previewFileName("microsoft/mai-voice-2.1-flash", "en-US-Harper:MAI-Voice-2.1");
  assert.match(a, /^[a-z0-9-]+\.mp3$/);
  assert.notEqual(a, b);
  assert.equal(a, previewFileName("microsoft/mai-voice-2.1", "en-US-Harper:MAI-Voice-2.1"));
});

test("sample line follows the voice's language", () => {
  assert.equal(previewLanguage("microsoft/mai-voice-2.1", "fr-FR-Marc:MAI-Voice-2.1"), "fr");
  assert.equal(previewLanguage("deepgram/aura-2", "aura-2-agathe-fr"), "fr");
  assert.equal(previewLanguage("hexgrad/kokoro-82m", "jf_alpha"), "ja");
  assert.equal(previewLanguage("hexgrad/kokoro-82m", "bm_george"), "en");
  assert.equal(previewLanguage("elevenlabs/eleven-v3", "george"), "en");
  assert.match(previewSampleText("microsoft/mai-voice-2.1", "de-DE-Mia:MAI-Voice-2.1"), /Stimme/);
  // Languages without a line fall back to English.
  assert.match(previewSampleText("x/y", "sw_amani"), /Hello/);
});

function stubVoices(models: PaidVoiceModel[], fail: (voice: string) => AIError | null = () => null) {
  const calls: string[] = [];
  const pv: PaidVoices = {
    async catalog() { return { keys: { openrouter: true, google: false }, models }; },
    async synthesize(id, text) {
      const p = parsePaidVoice(id)!;
      calls.push(`${p.model}|${p.voice}|${text}`);
      const err = fail(p.voice);
      if (err) throw err;
      return { audio: Buffer.from(`mp3:${p.voice}`).toString("base64"), mime: "audio/mpeg", wordBoundaries: [], costUsd: 0.001, cached: false };
    },
  };
  return { pv, calls };
}

const MODELS: PaidVoiceModel[] = [
  { service: "openrouter", id: "elevenlabs/eleven-v3", name: "Eleven v3", provider: "ElevenLabs", description: "", usdPerChar: 0.00008, voices: ["george", "sarah"] },
  { service: "openrouter", id: "deepgram/aura-2", name: "Aura 2", provider: "Deepgram", description: "", usdPerChar: 0.00003, voices: ["aura-2-agathe-fr"] },
];

test("generator writes one clip per voice, a manifest, and never pays twice", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vp-"));
  const { pv, calls } = stubVoices(MODELS);
  const r1 = await generateVoicePreviews({ paidVoices: pv, outDir: dir, transcode: async (b) => Buffer.concat([b, Buffer.from("!")]) });
  assert.equal(r1.created, 3);
  assert.equal(calls.length, 3);
  assert.ok(calls.some((c) => c.startsWith("deepgram/aura-2|aura-2-agathe-fr|Bonjour")));

  const manifest = JSON.parse(fs.readFileSync(path.join(dir, "manifest.json"), "utf8"));
  const file = manifest.clips[previewKey("elevenlabs/eleven-v3", "george")];
  assert.equal(fs.readFileSync(path.join(dir, file), "utf8"), "mp3:george!");

  const r2 = await generateVoicePreviews({ paidVoices: pv, outDir: dir });
  assert.equal(r2.created, 0);
  assert.equal(r2.skipped, 3);
  assert.equal(calls.length, 3);
});

test("generator respects --limit and --only, and keeps going past one bad voice", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vp-"));
  const { pv } = stubVoices(MODELS, (v) => (v === "george" ? new AIError("bad_request", "nope", { retryable: false }) : null));
  const r = await generateVoicePreviews({ paidVoices: pv, outDir: dir, only: "eleven" });
  assert.equal(r.total, 2);
  assert.equal(r.created, 1);
  assert.equal(r.failed.length, 1);

  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), "vp-"));
  const r2 = await generateVoicePreviews({ paidVoices: stubVoices(MODELS).pv, outDir: dir2, limit: 1 });
  assert.equal(r2.created, 1);
});

test("generator stops at the budget instead of failing every voice", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vp-"));
  const { pv, calls } = stubVoices(MODELS, () => new AIError("budget_exceeded", "Daily AI budget reached", { retryable: false }));
  const r = await generateVoicePreviews({ paidVoices: pv, outDir: dir, concurrency: 1 });
  assert.equal(calls.length, 1);
  assert.equal(r.failed.length, 1);
});

test("generator refuses to run without a key", async () => {
  const pv: PaidVoices = { catalog: async () => ({ keys: { openrouter: false, google: false }, models: MODELS }), synthesize: async () => { throw new Error("unreachable"); } };
  await assert.rejects(generateVoicePreviews({ paidVoices: pv, outDir: os.tmpdir() }), /No OpenRouter key/);
});
