import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import path from "path";
import { addBookFiles, listBookFiles, scanLibraryFolder } from "./library-scan";

function library(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "codex-scan-"));
  fs.mkdirSync(path.join(dir, "sub"));
  for (const f of ["a.epub", "b.CBZ", "notes.txt", "sub/c.pdf"]) fs.writeFileSync(path.join(dir, f), "x");
  return dir;
}

test("scan: lists supported files recursively; a missing folder is empty", async () => {
  const dir = library();
  assert.deepEqual((await listBookFiles(dir)).map((f) => path.relative(dir, f)).sort(), ["a.epub", "b.CBZ", path.join("sub", "c.pdf")]);
  assert.deepEqual(await listBookFiles(path.join(dir, "nope")), []);
});

test("scan: known files are never opened, and concurrent scans add a file once", async () => {
  const dir = library();
  const known = new Set([path.join(dir, "a.epub")]);
  const read: string[] = [];
  const deps = {
    skip: () => new Set(known),
    read: (f: string) => { read.push(f); return f; },
    add: (rows: string[]) => { rows.forEach((r) => known.add(r)); return rows; },
  };
  const [first, second] = await Promise.all([scanLibraryFolder(dir, deps), scanLibraryFolder(dir, deps)]);
  assert.equal(first.length, 2);
  assert.deepEqual(second, []);
  assert.equal(read.length, 2);
  assert.ok(!read.includes(path.join(dir, "a.epub")));
});

test("scan: a file that can't be read is skipped; the rest are added in batches", async () => {
  const batches: number[] = [];
  const files = Array.from({ length: 45 }, (_, i) => `f${i}`);
  const added = await addBookFiles(files, {
    read: (f) => { if (f === "f3") throw new Error("locked"); return f; },
    add: (rows) => { batches.push(rows.length); return rows; },
  });
  assert.equal(added.length, 44);
  assert.deepEqual(batches, [20, 20, 4]);
});
