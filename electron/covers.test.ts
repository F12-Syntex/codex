import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { CoverStore } from "./covers";
import { openSqlJsDb } from "./db/sqljs";

const uri = (s: string, mime = "image/png") => `data:${mime};base64,${Buffer.from(s).toString("base64")}`;
const store = (shrink: (b: Buffer) => Buffer | null = () => null) =>
  new CoverStore(fs.mkdtempSync(path.join(os.tmpdir(), "codex-covers-")), shrink);
const fileOf = (s: CoverStore, url: string) => path.join(s.dir, path.basename(url));

test("covers: data URIs become files; other values pass through", () => {
  const s = store();
  const url = s.save(uri("pic"));
  assert.match(url, /^app:\/\/\.\/covers\/[0-9a-f]{32}\.png$/);
  assert.equal(fs.readFileSync(fileOf(s, url), "utf8"), "pic");
  assert.equal(s.save(uri("pic")), url, "same image, same file");
  for (const v of ["", "https://x/y.jpg", url, "data:image/svg+xml;base64,AAAA"]) assert.equal(s.save(v), v);
  assert.match(store(() => Buffer.from("small")).save(uri("big")), /\.jpg$/);
});

test("covers: migration moves inline covers once; release keeps shared files", async () => {
  const db = await openSqlJsDb();
  db.exec("CREATE TABLE items (id INTEGER PRIMARY KEY, cover TEXT)");
  for (const c of [uri("a"), uri("a"), "", "https://x/y.jpg"]) db.run("INSERT INTO items (cover) VALUES (?)", [c]);
  const s = store();
  assert.equal(await s.migrate(db, 0), 2);
  assert.equal(await s.migrate(db, 0), 0);
  const [a, b, empty, web] = db.all<{ cover: string }>("SELECT cover FROM items ORDER BY id").map((r) => r.cover);
  assert.equal(a, b);
  assert.deepEqual([empty, web], ["", "https://x/y.jpg"]);

  db.run("DELETE FROM items WHERE id = 1");
  s.release(db, a);
  assert.ok(fs.existsSync(fileOf(s, a)), "still used by item 2");
  db.run("DELETE FROM items WHERE id = 2");
  s.release(db, a);
  assert.ok(!fs.existsSync(fileOf(s, a)));
});
