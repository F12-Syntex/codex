/**
 * Premium Read Aloud voices (OpenRouter `/audio/speech`) with a stubbed `fetch`: catalog filtering
 * and pricing, request body, no re-billing for repeated text, error mapping and the budget guard.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createPaidVoices, parseSpeechModels } from "./tts/paid-voices";
import { paidVoiceId, parsePaidVoice } from "./shared/tts/voices";
import { AIError } from "./ai/errors";

const CATALOG = {
  data: [
    {
      id: "elevenlabs/eleven-v3", name: "ElevenLabs: Eleven v3", description: "Expressive",
      pricing: { prompt: "0.00008", completion: "0" }, supported_voices: ["george", "sarah"],
      endpoints: ["/api/v1/audio/speech"],
    },
    {
      id: "hexgrad/kokoro-82m", name: "hexgrad: Kokoro 82M",
      pricing: { prompt: "0.00000062", completion: "0" }, supported_voices: ["af_heart"],
      endpoints: ["/api/v1/audio/speech"],
    },
    // token-priced (completion > 0): estimate would be wrong → excluded
    { id: "google/gemini-tts", name: "Google: Gemini TTS", pricing: { prompt: "0.0000005", completion: "0.000009" }, supported_voices: ["Puck"], endpoints: ["/api/v1/audio/speech"] },
    // free → excluded (not a paid voice, and $0 per char can't be estimated)
    { id: "sesame/csm-1b:free", name: "Sesame: CSM (free)", pricing: { prompt: "0", completion: "0" }, supported_voices: ["a"], endpoints: ["/api/v1/audio/speech"] },
    // pcm-only family → excluded (an mp3 request is rejected)
    { id: "heygen/heygen-voice-1", name: "HeyGen: HeyGen Voice", pricing: { prompt: "0.000015", completion: "0" }, supported_voices: ["nadine"], endpoints: ["/api/v1/audio/speech"] },
    // no voices → excluded
    { id: "fish-audio/s1", name: "Fish Audio: S1", pricing: { prompt: "0.000015", completion: "0" }, supported_voices: [], endpoints: ["/api/v1/audio/speech"] },
    // chat model → excluded
    { id: "openai/gpt-audio", name: "OpenAI: GPT Audio", pricing: { prompt: "0.0000025", completion: "0.00001" }, endpoints: ["/api/v1/chat/completions"] },
  ],
};

interface Call { url: string; init?: RequestInit }

function stub(speech: (call: Call) => Response) {
  const calls: Call[] = [];
  const f = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    if (url.includes("/models")) return new Response(JSON.stringify(CATALOG), { status: 200 });
    return speech({ url, init });
  }) as unknown as typeof fetch;
  return { f, calls, speechCalls: () => calls.filter((c) => c.url.endsWith("/audio/speech")) };
}

const mp3 = () => new Response(new Uint8Array([0xff, 0xfb, 0x90, 0x00]), { status: 200, headers: { "content-type": "audio/mpeg" } });
const voiceId = (model: string, voice: string) => paidVoiceId("openrouter", model, voice);

test("paid voices: catalog keeps per-character priced speech models, cheapest first", () => {
  const models = parseSpeechModels(CATALOG);
  assert.deepEqual(models.map((m) => m.id), ["hexgrad/kokoro-82m", "elevenlabs/eleven-v3"]);
  assert.equal(models[1].provider, "ElevenLabs");
  assert.equal(models[1].name, "Eleven v3");
  assert.equal(models[1].usdPerChar, 0.00008);
});

test("paid voices: voice ids round-trip even when model/voice contain ':' and '/'", () => {
  assert.deepEqual(parsePaidVoice(voiceId("microsoft/mai-voice-2.1", "en-US-Harper:MAI-Voice-2.1")), {
    service: "openrouter",
    model: "microsoft/mai-voice-2.1",
    voice: "en-US-Harper:MAI-Voice-2.1",
  });
  assert.equal(parsePaidVoice("en-US-ChristopherNeural"), null);
  assert.equal(parsePaidVoice("openrouter|broken"), null);
});

test("paid voices: request body asks for mp3 without speed, cost = chars × price", async () => {
  const spent: number[] = [];
  const { f, speechCalls } = stub(() => mp3());
  const pv = createPaidVoices({ getApiKey: () => "sk-test", fetch: f, onSpend: (r) => spent.push(r.costUsd) });
  const text = "Hello there, reader."; // 20 chars
  const r = await pv.synthesize(voiceId("elevenlabs/eleven-v3", "george"), text);
  assert.equal(r.mime, "audio/mpeg");
  assert.ok(r.audio.length > 0);
  assert.equal(r.cached, false);
  assert.ok(Math.abs(r.costUsd - 20 * 0.00008) < 1e-12);
  assert.deepEqual(spent, [r.costUsd]);

  const call = speechCalls()[0];
  const body = JSON.parse(String(call.init?.body));
  assert.deepEqual(body, { model: "elevenlabs/eleven-v3", input: text, voice: "george", response_format: "mp3" });
  assert.equal((call.init?.headers as Record<string, string>).Authorization, "Bearer sk-test");
});

test("paid voices: the same paragraph is never billed twice (cache + in-flight sharing)", async () => {
  let billed = 0;
  const { f, speechCalls } = stub(() => mp3());
  const pv = createPaidVoices({ getApiKey: () => "k", fetch: f, onSpend: () => billed++ });
  const id = voiceId("hexgrad/kokoro-82m", "af_heart");
  const [a, b] = await Promise.all([pv.synthesize(id, "One."), pv.synthesize(id, "One.")]);
  const c = await pv.synthesize(id, "One.");
  assert.equal(speechCalls().length, 1);
  assert.equal(billed, 1);
  assert.equal(a.cached, false);
  assert.equal(b.cached, true);
  assert.equal(c.cached, true);
  assert.equal(c.costUsd, 0);
  await pv.synthesize(id, "Two.");
  assert.equal(speechCalls().length, 2);
});

test("paid voices: no key, credits exhausted and budget reached surface as AIErrors without a charge", async () => {
  const { f, speechCalls } = stub(() => new Response(JSON.stringify({ error: { message: "Insufficient credits" } }), { status: 402 }));
  const id = voiceId("hexgrad/kokoro-82m", "af_heart");

  const noKey = createPaidVoices({ getApiKey: () => null, fetch: f });
  await assert.rejects(noKey.synthesize(id, "x"), (e: unknown) => e instanceof AIError && e.code === "no_api_key");

  let billed = 0;
  const broke = createPaidVoices({ getApiKey: () => "k", fetch: f, onSpend: () => billed++ });
  await assert.rejects(broke.synthesize(id, "x"), (e: unknown) => e instanceof AIError && e.code === "budget_exceeded");
  assert.equal(billed, 0);

  const capped = createPaidVoices({
    getApiKey: () => "k",
    fetch: f,
    guard: () => new AIError("budget_exceeded", "Daily AI budget reached"),
  });
  const before = speechCalls().length;
  await assert.rejects(capped.synthesize(id, "x"), (e: unknown) => e instanceof AIError && e.code === "budget_exceeded");
  assert.equal(speechCalls().length, before, "the guard stops the request before it is sent");
});

test("paid voices: a rejected voice (400) is a bad_request, not retried", async () => {
  const { f, speechCalls } = stub(() => new Response(JSON.stringify({ error: { message: "Unsupported response_format" } }), { status: 400 }));
  const pv = createPaidVoices({ getApiKey: () => "k", fetch: f });
  await assert.rejects(pv.synthesize(voiceId("elevenlabs/eleven-v3", "george"), "x"), (e: unknown) => e instanceof AIError && e.code === "bad_request");
  assert.equal(speechCalls().length, 1);
});

test("paid voices: transient failures retry, then succeed with one charge", async () => {
  let n = 0;
  let billed = 0;
  const waits: number[] = [];
  const { f, speechCalls } = stub(() => (++n < 3 ? new Response("{}", { status: 503 }) : mp3()));
  const pv = createPaidVoices({ getApiKey: () => "k", fetch: f, onSpend: () => billed++, sleep: async (ms) => void waits.push(ms) });
  const r = await pv.synthesize(voiceId("hexgrad/kokoro-82m", "af_heart"), "Hi.");
  assert.equal(r.cached, false);
  assert.equal(speechCalls().length, 3);
  assert.deepEqual(waits, [1000, 2000]);
  assert.equal(billed, 1);
});

test("paid voices: unplayable audio is rejected and not cached", async () => {
  const { f, speechCalls } = stub(() => new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "audio/pcm" } }));
  const pv = createPaidVoices({ getApiKey: () => "k", fetch: f });
  const id = voiceId("hexgrad/kokoro-82m", "af_heart");
  await assert.rejects(pv.synthesize(id, "x"), (e: unknown) => e instanceof AIError && e.code === "bad_request");
  await assert.rejects(pv.synthesize(id, "x"));
  assert.equal(speechCalls().length, 2, "a rejected clip is not served from cache");
});

test("paid voices: labels keep the voice's language", async () => {
  const { paidVoiceLabel } = await import("./shared/tts/voices");
  assert.deepEqual(paidVoiceLabel("aura-2-agathe-fr"), { name: "Agathe", locale: "fr" });
  assert.deepEqual(paidVoiceLabel("en-US-Harper:MAI-Voice-2.1"), { name: "Harper", locale: "en-US" });
  assert.deepEqual(paidVoiceLabel("en_paul_sad"), { name: "Paul sad", locale: "en" });
  assert.deepEqual(paidVoiceLabel("English_expressive_narrator"), { name: "Expressive narrator", locale: "en" });
  assert.deepEqual(paidVoiceLabel("bm_george"), { name: "George", locale: "en-GB" });
  assert.deepEqual(paidVoiceLabel("george"), { name: "George", locale: undefined });
});

test("paid voices: catalog reports the keys and survives a failed fetch", async () => {
  const f = (async () => { throw new Error("offline"); }) as unknown as typeof fetch;
  const pv = createPaidVoices({ getApiKey: () => null, fetch: f });
  const c = await pv.catalog();
  assert.deepEqual(c.keys, { openrouter: false, google: false });
  assert.ok(c.models.every((m) => m.service === "google"), "Google's voices need no price list");
});
