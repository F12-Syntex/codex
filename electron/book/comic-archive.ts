/**
 * Comic archives, one page at a time. The container is told from its first bytes, not from the
 * extension: many .cbr files are really ZIPs and the other way round.
 *
 * - ZIP: random access straight from the file (`zip-reader.ts`).
 * - RAR: unpacked by the official unrar code (WebAssembly) into a temp folder, one page per
 *   event-loop turn, so main stays responsive. A requested page jumps the queue, except in "solid"
 *   archives, where a page can only be read after every page before it.
 *
 * No `electron` import. No renderer ever passes an archive path here: see `comic-store.ts`.
 */

import fs from "fs";
import os from "os";
import path from "path";
import type { Extractor, FileHeader } from "node-unrar-js";
import { comparePagePaths, isPagePath } from "../shared/comic/layout";
import type { ComicPageSize } from "../shared/comic/types";
import { imageSize } from "./image-info";
import { readZipEntry, readZipEntryStart, readZipIndex, type ZipEntry } from "./zip-reader";

export interface ComicArchive {
  /** Page paths in reading order. */
  readonly names: string[];
  /** Every file in a ZIP; empty for RAR, which earlier versions couldn't open. */
  readonly entries: readonly string[];
  /** Raw image bytes. */
  readPage(index: number): Promise<Buffer>;
  /** Pixel sizes; {0,0} for a page whose header can't be read. */
  sizes(): Promise<ComicPageSize[]>;
  /** True when `sizes()` has to unpack the archive first. */
  readonly slowSizes: boolean;
  /** ComicInfo.xml, when it is cheap to read. */
  comicInfo(): Promise<string | null>;
  close(): void;
}

const NO_PAGES = "There are no images in this archive.";
const LOCKED = "This comic is password protected.";
const HEADER_BYTES = 16 * 1024;
const LONG_HEADER_BYTES = 512 * 1024; // JPEGs with an embedded preview or colour profile
const UNKNOWN: ComicPageSize = { width: 0, height: 0 };

export function detectContainer(filePath: string): "zip" | "rar" | "7z" | "unknown" {
  const fd = fs.openSync(filePath, "r");
  try {
    const b = Buffer.alloc(8);
    fs.readSync(fd, b, 0, 8, 0);
    if (b.toString("latin1", 0, 4) === "Rar!") return "rar";
    if (b.toString("latin1", 0, 2) === "PK") return "zip";
    if (b.readUInt32BE(0) === 0x377abcaf) return "7z";
    return "unknown";
  } finally {
    fs.closeSync(fd);
  }
}

export async function openComicArchive(filePath: string): Promise<ComicArchive> {
  switch (detectContainer(filePath)) {
    case "rar": return openRar(filePath);
    case "7z": throw new Error("7-Zip comics (CB7) can’t be opened yet.");
    default: return openZip(filePath);
  }
}

// ── ZIP ─────────────────────────────────────────────────────────────────────

/** Page entries in reading order. Shared with the synchronous cover reader in `metadata.ts`. */
export function zipPages(entries: readonly ZipEntry[]): ZipEntry[] {
  return entries.filter((e) => isPagePath(e.name)).sort((a, b) => comparePagePaths(a.name, b.name));
}

function openZip(filePath: string): ComicArchive {
  const entries = readZipIndex(filePath);
  const pages = zipPages(entries);
  if (pages.length === 0) throw new Error(NO_PAGES);
  if (pages[0].encrypted) throw new Error(LOCKED);
  const measure = async (e: ZipEntry): Promise<ComicPageSize> => {
    try {
      return imageSize(await readZipEntryStart(filePath, e, HEADER_BYTES))
        ?? imageSize(await readZipEntryStart(filePath, e, LONG_HEADER_BYTES))
        ?? UNKNOWN;
    } catch {
      return UNKNOWN; // damaged page: the reader shows a notice in its place
    }
  };
  return {
    names: pages.map((e) => e.name),
    entries: entries.map((e) => e.name),
    slowSizes: false,
    readPage: (i) => readZipEntry(filePath, pages[i]),
    async sizes() {
      const out: ComicPageSize[] = [];
      const BATCH = 16;
      for (let i = 0; i < pages.length; i += BATCH) out.push(...await Promise.all(pages.slice(i, i + BATCH).map(measure)));
      return out;
    },
    async comicInfo() {
      const e = entries.find((x) => /(^|\/)comicinfo\.xml$/i.test(x.name));
      return e ? (await readZipEntry(filePath, e)).toString("utf8") : null;
    },
    close() {},
  };
}

// ── RAR ─────────────────────────────────────────────────────────────────────

const TEMP_PREFIX = "codex-comics-";
let tempRoot: string | null = null;

function newTempDir(): string {
  if (!tempRoot || !fs.existsSync(tempRoot)) tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), TEMP_PREFIX));
  return fs.mkdtempSync(path.join(tempRoot, "c"));
}

/** Remove this process's unpacked pages (on quit). */
export function removeComicTemp(): void {
  if (tempRoot) fs.rmSync(tempRoot, { recursive: true, force: true });
  tempRoot = null;
}

/** Remove folders a crashed run left behind; other running copies' folders are recent. */
export function removeStaleComicTemp(maxAgeMs = 2 * 24 * 3600_000): void {
  try {
    for (const d of fs.readdirSync(os.tmpdir())) {
      if (!d.startsWith(TEMP_PREFIX)) continue;
      const full = path.join(os.tmpdir(), d);
      if (full !== tempRoot && Date.now() - fs.statSync(full).mtimeMs > maxAgeMs) fs.rmSync(full, { recursive: true, force: true });
    }
  } catch { /* best effort */ }
}

const nextTurn = () => new Promise<void>((r) => setImmediate(r));

function rarError(err: unknown): Error {
  const reason = (err as { reason?: string } | null)?.reason;
  if (reason === "ERAR_MISSING_PASSWORD" || reason === "ERAR_BAD_PASSWORD") return new Error(LOCKED);
  if (reason) return new Error("The archive is damaged or incomplete.");
  return err instanceof Error ? err : new Error(String(err));
}

async function openRar(filePath: string): Promise<ComicArchive> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { createExtractorFromFile } = require("node-unrar-js") as typeof import("node-unrar-js");
  let dir = "";
  const indexOf = new Map<string, number>();
  const pagePath = (i: number) => path.join(dir, `${i}.bin`);

  /** The library routes file callbacks through one global slot; claim it before every step. */
  const claim = (x: Extractor) => { (x as unknown as { unrar: { extractor: unknown } }).unrar.extractor = x; };
  const extractor = () => createExtractorFromFile({
    filepath: filePath,
    targetPath: dir,
    // Never the archive's own names: they could point outside the folder.
    filenameTransform: (name) => { const i = indexOf.get(name); return i === undefined ? "other.bin" : `${i}.bin`; },
  });

  let headers: FileHeader[];
  let solid: boolean;
  try {
    const x = await extractor();
    claim(x);
    const list = x.getFileList();
    solid = list.arcHeader.flags.solid;
    headers = [...list.fileHeaders].filter((h) => !h.flags.directory && isPagePath(h.name));
  } catch (err) {
    throw rarError(err);
  }
  if (headers.length === 0) throw new Error(NO_PAGES);
  if (headers.some((h) => h.flags.encrypted)) throw new Error(LOCKED);
  const names = headers.map((h) => h.name).sort(comparePagePaths);
  names.forEach((n, i) => indexOf.set(n, i));
  dir = newTempDir();

  const state: ("todo" | "done" | "failed")[] = names.map(() => "todo");
  let closed = false;
  let waiting: (() => void)[] = [];
  const wake = () => { const w = waiting; waiting = []; for (const f of w) f(); };

  /** Unpacks matching pages one per turn. Synchronous between turns, so files are always whole. */
  async function unpack(want: (i: number) => boolean): Promise<void> {
    for (;;) {
      const x = await extractor();
      let failed = -1;
      try {
        claim(x);
        const { files } = x.extract({ files: (h) => { const i = indexOf.get(h.name); return i !== undefined && state[i] === "todo" && want(i); } });
        for (;;) {
          if (closed) { claim(x); (x as unknown as { closeArc(): void }).closeArc(); return; } // frees the file handle
          claim(x);
          const step = files.next();
          if (step.done) return;
          const i = indexOf.get(step.value.fileHeader.name);
          if (i !== undefined) state[i] = "done";
          wake();
          await nextTurn();
        }
      } catch (err) {
        // One damaged page: mark it and carry on with the others.
        failed = indexOf.get((err as { file?: string }).file ?? "") ?? -1;
        if (failed < 0 || state[failed] !== "todo") throw rarError(err);
        state[failed] = "failed";
        wake();
        if (solid) return; // nothing after it can be decoded
      }
    }
  }

  let all: Promise<void> | null = null;
  const unpackAll = () => (all ??= unpack(() => true).catch(() => undefined).then(() => {
    state.forEach((s, i) => { if (s === "todo") state[i] = "failed"; });
    wake();
  }));
  void unpackAll();

  return {
    names,
    entries: [],
    slowSizes: true,
    async readPage(i) {
      if (state[i] === "todo" && !solid) await unpack((k) => k === i).catch(() => undefined);
      while (state[i] === "todo" && !closed) await new Promise<void>((r) => waiting.push(r));
      if (closed) throw new Error("The comic was closed.");
      if (state[i] === "failed") throw new Error(`Damaged page: ${names[i]}`);
      return fs.promises.readFile(pagePath(i));
    },
    async sizes() {
      await unpackAll();
      if (closed) throw new Error("The comic was closed.");
      return names.map((_, i) => {
        if (state[i] !== "done") return UNKNOWN;
        try {
          const fd = fs.openSync(pagePath(i), "r");
          try {
            const buf = Buffer.alloc(LONG_HEADER_BYTES);
            return imageSize(buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, 0))) ?? UNKNOWN;
          } finally {
            fs.closeSync(fd);
          }
        } catch {
          return UNKNOWN;
        }
      });
    },
    comicInfo: async () => null,
    close() {
      closed = true;
      wake();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}
