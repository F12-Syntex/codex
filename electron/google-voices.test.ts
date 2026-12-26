/** Google's voices with a stubbed `fetch`: the request, the audio, the bill, and its errors. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createPaidVoices } from "./tts/paid-voices";
import { GOOGLE_VOICES, googleModels } from "./tts/google-voices";
import { pcmFrom } from "./tts/mp3";
import { paidVoiceId } from "./shared/tts/voices";
import { AIError } from "./ai/errors";

const BEFORE = Date.UTC(2026, 11, 24);
const AFTER = Date.UTC(2027, 0, 2);
const KORE = paidVoiceId("google", "gemini-3.8-flash-tts", "Kore");

function wav(seconds: number, rate = 24_000): Buffer {
  const data = Buffer.alloc(Math.round(seconds * rate) * 2);
  for (let i = 0; i < data.length / 2; i++) data.writeInt16LE(Math.round(Math.sin(i / 20) * 9000), i * 2);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24); h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
const reply = (extra: object = {}, audio = wav(2)) => new Response(JSON.stringify({
  candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: audio.toString("base64") } }] }, finishReason: "STOP" }],
  usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 50 },
  ...extra,
}));
const failure = (status: number, details: object[], message = "no") => new Response(JSON.stringify({ error: { code: status, message, details } }), { status });

function setup(answer: () => Response, now = BEFORE) {
  const calls: { url: string; init: RequestInit }[] = [];
  const spent: number[] = [];
  const waits: number[] = [];
  const pv = createPaidVoices({
    getApiKey: (s) => (s === "google" ? "g-key" : null),
    fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return answer(); }) as unknown as typeof fetch,
    now: () => now,
    onSpend: (r) => spent.push(r.costUsd),
    sleep: async (ms) => void waits.push(ms),
  });
  return { pv, calls, spent, waits };
}
const code = (c: string) => (e: unknown) => e instanceof AIError && e.code === c;

test("google voices: asks Google itself with the reader's key, and returns mp3", async () => {
  const { pv, calls, spent } = setup(() => reply());
  const r = await pv.synthesize(KORE, "Call me Ishmael.");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent");
  assert.equal((calls[0].init.headers as Record<string, string>)["x-goog-api-key"], "g-key");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    contents: [{ role: "user", parts: [{ text: "Call me Ishmael." }] }],
    generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { voice: "Kore" } } },
  });
  const audio = Buffer.from(r.audio, "base64");
  assert.equal(audio[0], 0xff, "starts with an mp3 frame");
  assert.ok(audio.length > 12_000 && audio.length < 20_000, `2 s at 64 kbps, got ${audio.length} bytes`);
  // 10 text tokens at $0.50 and 50 audio tokens at $9 per million.
  assert.ok(Math.abs(spent[0] - (10 * 0.5 + 50 * 9) / 1e6) < 1e-12);
  assert.equal(r.costUsd, spent[0]);
});

test("google voices: prices double in January 2027", async () => {
  const [a, b] = [googleModels(BEFORE), googleModels(AFTER)];
  assert.ok(a.every((m, i) => Math.abs(b[i].usdPerChar - 2 * m.usdPerChar) < 1e-15));
  // About $0.19 and $0.28 for an average chapter of 9,400 characters.
  assert.deepEqual(b.map((m) => (m.usdPerChar * 9400).toFixed(2)), ["0.19", "0.28"]);
  assert.equal(new Set(GOOGLE_VOICES).size, 30);
});

test("google voices: a bad key, a refused passage and a spent allowance are not retried", async () => {
  const cases: [() => Response, string][] = [
    [() => failure(400, [{ reason: "API_KEY_INVALID" }]), "auth"],
    [() => reply({ candidates: [{ finishReason: "PROHIBITED_CONTENT" }] }), "content_filtered"],
    [() => reply({ candidates: [], promptFeedback: { blockReason: "SAFETY" } }), "content_filtered"],
    [() => failure(429, [{ violations: [{ quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier" }] }, { retryDelay: "5s" }]), "rate_limited"],
    [() => failure(429, [{ retryDelay: "55s" }]), "rate_limited"],
  ];
  for (const [answer, want] of cases) {
    const { pv, calls, spent } = setup(answer);
    await assert.rejects(pv.synthesize(KORE, "x"), code(want));
    assert.equal(calls.length, 1, want);
    assert.equal(spent.length, 0);
  }
});

test("google voices: waits as long as Google asks, then goes on", async () => {
  let n = 0;
  const { pv, waits } = setup(() => (++n === 1 ? failure(429, [{ retryDelay: "12.5s" }]) : reply()));
  await pv.synthesize(KORE, "x");
  assert.deepEqual(waits, [12_500]);
});

test("google voices: reads raw samples too, and refuses what it can't decode", () => {
  const raw = pcmFrom(Buffer.from([0, 0, 0, 64]), "audio/L16;codec=pcm;rate=16000");
  assert.equal(raw.sampleRate, 16_000);
  assert.deepEqual([...raw.samples], [0, 0.5]);
  assert.throws(() => pcmFrom(Buffer.from("OggS...."), "audio/ogg"), code("bad_request"));
  assert.equal(pcmFrom(wav(1), "audio/wav").samples.length, 24_000);
});

test("google voices: audio that is cut short is still counted as paid for", async () => {
  const cut = () => reply({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "audio/wav", data: wav(1).toString("base64") } }] }, finishReason: "MAX_TOKENS" }] });
  const { pv, calls, spent } = setup(cut);
  await assert.rejects(pv.synthesize(KORE, "Call me Ishmael."), code("truncated"));
  assert.equal(calls.length, 1);
  assert.equal(spent.length, 1);
  assert.ok(Math.abs(spent[0] - (10 * 0.5 + 50 * 9) / 1e6) < 1e-12);
});
