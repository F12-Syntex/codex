/** Paid audio on disk: replays after a restart are free, the limit holds, and damage is only a miss. */

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { runMigrations } from "./db/migrate";
import { openSqlJsDb } from "./db/sqljs";
import { speechMigrations } from "./speech/schema";
import { createAudioStore } from "./tts/audio-store";
import { createPaidVoices } from "./tts/paid-voices";
import { paidVoiceId, splitForSpeech } from "./shared/tts/voices";
import { pickVoice } from "./shared/speech/cast";

const V = paidVoiceId("openrouter", "hexgrad/kokoro-82m", "af_heart");

async function setup() {
  const db = await openSqlJsDb();
  db.exec("CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  const report = runMigrations(db, [{ area: "speech", migrations: speechMigrations }]);
  assert.deepEqual(report.errors, []);
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "audio-")), "speech-audio");
  let t = 0;
  const open = () => createAudioStore(db, dir, () => ++t);
  const files = () => (fs.existsSync(dir) ? fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith(".mp3")) : []);
  return { db, dir, open, files };
}

test("saved audio: after a restart it plays without paying, without a key and over budget", async () => {
  const { open } = await setup();
  let calls = 0;
  const f = (async (url: string) => {
    if (url.includes("/models")) return new Response("{}");
    calls++;
    return new Response(new Uint8Array([0xff, 0xfb, 1, 2]), { headers: { "content-type": "audio/mpeg" } });
  }) as unknown as typeof fetch;
  const first = await createPaidVoices({ getApiKey: () => "k", fetch: f, store: open() }).synthesize(V, "Once.");
  const offline = createPaidVoices({ getApiKey: () => null, guard: () => { throw new Error("asked to pay"); }, fetch: f, store: open() });
  const again = await offline.synthesize(V, "Once.");
  assert.equal(calls, 1);
  assert.equal(again.audio, first.audio);
  assert.deepEqual([first.cached, again.cached, again.costUsd], [false, true, 0]);
});

test("saved audio: another voice or text is another clip", async () => {
  const s = (await setup()).open();
  await s.put(V, "One.", Buffer.from("a"));
  assert.equal(await s.get(V, "Two."), null);
  assert.equal(await s.get(paidVoiceId("google", "hexgrad/kokoro-82m", "af_heart"), "One."), null);
  assert.equal((await s.get(V, "One."))?.toString(), "a");
});

test("saved audio: over the limit, what was heard longest ago goes", async () => {
  const { open, files } = await setup();
  const s = open();
  const mb = Buffer.alloc(1024 * 1024);
  for (const t of ["a", "b", "c"]) await s.put(V, t, mb);
  await s.get(V, "a");
  const after = await s.setLimit(2);
  assert.deepEqual([after.clips, after.limitMb, files().length], [2, 2, 2]);
  assert.equal(await s.get(V, "b"), null);
  assert.ok(await s.get(V, "a"));
  await s.put(V, "d", mb);
  assert.equal(await s.get(V, "c"), null);
  assert.equal((await s.setLimit(null)).limitMb, null);
  assert.deepEqual([(await s.clear()).clips, files().length], [0, 0]);
});

test("saved audio: a lost file is a miss, and tidying matches the list with the folder", async () => {
  const { dir, open, files } = await setup();
  const s = open();
  await s.put(V, "kept", Buffer.from("1"));
  await s.put(V, "lost", Buffer.from("2"));
  await s.put(V, "gone", Buffer.from("3"));
  const all = files();
  const before = new Map(all.map((f) => [fs.readFileSync(path.join(dir, f), "utf8"), f]));
  fs.rmSync(path.join(dir, before.get("2")!));
  assert.equal(await s.get(V, "lost"), null);
  assert.equal(s.stats().clips, 2);
  fs.rmSync(path.join(dir, before.get("3")!));
  const stray = path.join(dir, "stray.mp3.part");
  fs.writeFileSync(stray, "x");
  fs.utimesSync(stray, 1, 1);
  await s.tidy();
  assert.equal(s.stats().clips, 1);
  assert.equal(fs.existsSync(stray), false);
  assert.equal((await s.get(V, "kept"))?.toString(), "1");
});

test("long passages are cut after a sentence, and nothing is lost", () => {
  const text = `Intro. ${"The sea was calm that night. ".repeat(20)}${"x".repeat(150)} end.`;
  const cuts = splitForSpeech(text, 7, text.length, 100);
  assert.ok(cuts.every(([a, b]) => b - a > 0 && b - a <= 100));
  assert.equal(cuts.map(([a, b]) => text.slice(a, b)).join(""), text.slice(7));
  assert.match(text.slice(...cuts[0]), /night\. $/);
  assert.deepEqual(splitForSpeech(text, 0, 50), [[0, 50]]);
});

test("a premium narrator still leaves characters with free voices", () => {
  const voices = [
    { shortName: "fr-FR-DeniseNeural", gender: "Female", locale: "fr-FR" },
    { shortName: "en-US-AvaNeural", gender: "Female", locale: "en-US" },
  ];
  const pick = pickVoice({ gender: "female", age: "adult" }, voices, paidVoiceId("google", "gemini-3.8-flash-tts", "Kore"), []);
  assert.equal(pick.voice, "en-US-AvaNeural");
});

test("saved audio: a clip replayed from memory counts as just heard", async () => {
  const { open } = await setup();
  const s = open();
  const mb = new Uint8Array(1024 * 1024).fill(0xff);
  const f = (async (url: string) => (url.includes("/models") ? new Response("{}") : new Response(mb, { headers: { "content-type": "audio/mpeg" } }))) as unknown as typeof fetch;
  const pv = createPaidVoices({ getApiKey: () => "k", fetch: f, store: s });
  for (const t of ["a", "b", "a"]) await pv.synthesize(V, t);
  await s.setLimit(1);
  assert.ok(await s.get(V, "a"));
  assert.equal(await s.get(V, "b"), null);
});
