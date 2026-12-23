/** `comic.translate`: how a page is cut, what is sent, and what comes back. */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createComicTranslateTask } from "./ai/tasks/comic-translate";
import { createOpenRouterClient } from "./ai/client";
import { AIError } from "./ai/errors";
import { parseModels } from "./ai/models";
import { createTaskContext } from "./ai/testing";
import { pageParts, partScale, PART_MAX_SIDE } from "./shared/comic/page-parts";
import type { ComicTranslateInput } from "./shared/comic/types";

const INPUT: ComicTranslateInput = { filePath: "/c/a.cbz", url: "codex-page://a/3?v=1", page: 3, direction: "rtl" };
const task = createComicTranslateTask({ page: async () => ["data:image/jpeg;base64,AAAA"] });
const caps = { json: true, jsonSchema: false, tools: true, reasoning: false };

test("a normal page is one part; a webtoon page is cut into overlapping parts that cover it", () => {
  assert.deepEqual(pageParts(1000, 1500), [{ x: 0, y: 0, width: 1000, height: 1500 }]);
  assert.deepEqual(pageParts(0, 100), []);
  const parts = pageParts(800, 9000);
  assert.equal(parts.length, 6);
  assert.equal(parts[0].y, 0);
  for (let i = 1; i < parts.length; i++) assert.ok(parts[i].y < parts[i - 1].y + parts[i - 1].height, "no gap");
  assert.equal(parts.at(-1)!.y + parts.at(-1)!.height, 9000);
  assert.ok(pageParts(100, 100_000).length <= 8);
  assert.equal(partScale({ x: 0, y: 0, width: 500, height: 800 }), 1, "small pages are not enlarged");
  assert.equal(partScale({ x: 0, y: 0, width: 1600, height: 3200 }), PART_MAX_SIDE / 3200);
});

test("the page goes out as a picture with the reading direction, and lines come back clean", async () => {
  const ctx = createTaskContext({ role: "chat", settings: { targetLanguage: "fr" }, providerOptions: { respond: () => JSON.stringify({
    sourceLang: "ja",
    lines: [{ kind: "speech", original: "誰だ", text: "Qui est là ?", speaker: "Garde" }, { kind: "shout", original: "x", text: "y" }, { kind: "sound", original: "ドン" }, null],
  }) } });
  const out = await task.run(INPUT, ctx.ctx);
  assert.deepEqual(out, { lang: "fr", sourceLang: "ja", lines: [
    { kind: "speech", original: "誰だ", text: "Qui est là ?", speaker: "Garde" }, { kind: "speech", original: "x", text: "y" },
  ] });
  const [system, user] = ctx.provider.calls[0].messages;
  assert.match(system.content, /right to left/);
  assert.match(system.content, /French/);
  assert.deepEqual(user.images, ["data:image/jpeg;base64,AAAA"]);
});

test("a model that can't read pictures, or a page that can't be read, says so without a request", async () => {
  const blind = createTaskContext({ role: "chat", capabilities: { ...caps, image: false } });
  await assert.rejects(task.run(INPUT, blind.ctx), (e: unknown) => e instanceof AIError && /can’t read pictures/.test(e.message));
  assert.equal(blind.provider.calls.length, 0);
  const broken = createComicTranslateTask({ page: async () => { throw new Error("bad zip"); } });
  await assert.rejects(broken.run(INPUT, createTaskContext({ role: "chat" }).ctx), /can’t be read/);
});

test("the answer is kept per page version, direction and language", () => {
  const key = (over: Partial<ComicTranslateInput>, targetLanguage = "en") =>
    task.key({ ...INPUT, ...over }, { settings: { targetLanguage } } as Parameters<typeof task.key>[1]);
  const base = key({});
  assert.equal(key({ bookTitle: "Other" }), base);
  for (const k of [key({ page: 4 }), key({ url: "codex-page://a/3?v=2" }), key({ direction: "ltr" }), key({}, "de")]) assert.notEqual(k, base);
});

test("the client sends pictures as image_url parts, and the catalog knows who reads them", async () => {
  let body: { messages: { content: unknown }[] } | null = null;
  const fetch = (async (_url: string, init: RequestInit) => {
    body = JSON.parse(String(init.body));
    return new Response(JSON.stringify({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] }), { status: 200 });
  }) as unknown as typeof globalThis.fetch;
  const client = createOpenRouterClient({ fetch, getApiKey: () => "k" } as Parameters<typeof createOpenRouterClient>[0]);
  await client.complete({ model: "m/x", signal: new AbortController().signal, messages: [{ role: "system", content: "s" }, { role: "user", content: "Page 1.", images: ["data:a", "data:b"] }] });
  assert.equal(body!.messages[0].content, "s");
  assert.deepEqual(body!.messages[1].content, [
    { type: "text", text: "Page 1." }, { type: "image_url", image_url: { url: "data:a" } }, { type: "image_url", image_url: { url: "data:b" } },
  ]);
  const models = parseModels({ data: [
    { id: "a", architecture: { input_modalities: ["text", "image"] } }, { id: "b", architecture: { input_modalities: ["text"] } }, { id: "c" },
  ] });
  assert.deepEqual(models.map((m) => m.capabilities.image), [true, false, undefined]);
});
