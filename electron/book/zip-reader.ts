/**
 * Random-access ZIP reading for comics: the index and single entries, without loading the archive
 * (adm-zip reads the whole file into memory, which is hundreds of MB for a scanned volume).
 * Supports stored and deflated entries and ZIP64. Files are opened per read, never held.
 */

import fs from "fs";
import { promisify } from "util";
import zlib from "zlib";

const inflateRaw = promisify(zlib.inflateRaw) as (b: Buffer, o?: zlib.ZlibOptions) => Promise<Buffer>;

export interface ZipEntry {
  name: string;
  method: number;
  encrypted: boolean;
  compressedSize: number;
  size: number;
  /** Offset of the local file header. */
  offset: number;
}

const EOCD = 0x06054b50;
const EOCD64 = 0x06064b50;
const EOCD64_LOCATOR = 0x07064b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX32 = 0xffffffff;

function readSync(fd: number, position: number, length: number): Buffer {
  const buf = Buffer.alloc(length);
  let got = 0;
  while (got < length) {
    const n = fs.readSync(fd, buf, got, length - got, position + got);
    if (n === 0) break;
    got += n;
  }
  return buf.subarray(0, got);
}

const big = (b: Buffer, at: number) => Number(b.readBigUInt64LE(at));

/** Central directory of the archive, directories left out. Throws when it isn't a readable ZIP. */
export function readZipIndex(filePath: string): ZipEntry[] {
  const fd = fs.openSync(filePath, "r");
  try {
    const fileSize = fs.fstatSync(fd).size;
    const tailStart = Math.max(0, fileSize - 65557); // 22-byte record + the longest comment
    const tail = readSync(fd, tailStart, fileSize - tailStart);
    let e = tail.length - 22;
    while (e >= 0 && tail.readUInt32LE(e) !== EOCD) e--;
    if (e < 0) throw new Error("The archive is damaged or incomplete.");

    let cdSize = tail.readUInt32LE(e + 12);
    let cdOffset = tail.readUInt32LE(e + 16);
    let cdEnd = tailStart + e;
    if (e >= 20 && tail.readUInt32LE(e - 20) === EOCD64_LOCATOR) {
      const at = big(tail, e - 20 + 8);
      const rec = readSync(fd, at, 56);
      if (rec.length === 56 && rec.readUInt32LE(0) === EOCD64) {
        cdSize = big(rec, 40);
        cdOffset = big(rec, 48);
        cdEnd = at;
      }
    }
    // Data in front of the archive (self-extractors) shifts every offset by the same amount.
    const shift = cdEnd - cdSize - cdOffset;
    if (shift < 0 || cdSize > fileSize) throw new Error("The archive is damaged or incomplete.");

    const cd = readSync(fd, cdOffset + shift, cdSize);
    const out: ZipEntry[] = [];
    for (let p = 0; p + 46 <= cd.length && cd.readUInt32LE(p) === CENTRAL; ) {
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      let compressedSize = cd.readUInt32LE(p + 20);
      let size = cd.readUInt32LE(p + 24);
      let offset = cd.readUInt32LE(p + 42);
      const extraEnd = Math.min(cd.length, p + 46 + nameLen + extraLen);
      for (let x = p + 46 + nameLen; x + 4 <= extraEnd; x += 4 + cd.readUInt16LE(x + 2)) {
        if (cd.readUInt16LE(x) !== 1) continue;
        let f = x + 4; // ZIP64: only the saturated fields are present, in this order
        const end = Math.min(extraEnd, f + cd.readUInt16LE(x + 2));
        const next = (v: number) => (v === MAX32 && f + 8 <= end ? big(cd, (f += 8) - 8) : v);
        size = next(size);
        compressedSize = next(compressedSize);
        offset = next(offset);
      }
      const raw = cd.subarray(p + 46, p + 46 + nameLen);
      const utf8 = raw.toString("utf8");
      const name = (utf8.includes("�") ? raw.toString("latin1") : utf8).replace(/\\/g, "/");
      if (!name.endsWith("/")) {
        out.push({
          name, compressedSize, size, offset: offset + shift,
          method: cd.readUInt16LE(p + 10),
          encrypted: (cd.readUInt16LE(p + 8) & 1) !== 0,
        });
      }
      p += 46 + nameLen + extraLen + commentLen;
    }
    return out;
  } finally {
    fs.closeSync(fd);
  }
}

function checkEntry(e: ZipEntry): void {
  if (e.encrypted) throw new Error("This comic is password protected.");
  if (e.method !== 0 && e.method !== 8) throw new Error(`Unsupported ZIP compression (method ${e.method}).`);
}

function dataStart(header: Buffer, e: ZipEntry): number {
  if (header.length < 30 || header.readUInt32LE(0) !== LOCAL) throw new Error(`Damaged entry: ${e.name}`);
  return e.offset + 30 + header.readUInt16LE(26) + header.readUInt16LE(28);
}

function complete(data: Buffer, expected: number, e: ZipEntry): Buffer {
  if (data.length < expected) throw new Error(`Damaged entry: ${e.name}`);
  return data;
}

export async function readZipEntry(filePath: string, e: ZipEntry): Promise<Buffer> {
  checkEntry(e);
  const fh = await fs.promises.open(filePath, "r");
  try {
    const header = Buffer.alloc(30);
    await fh.read(header, 0, 30, e.offset);
    const buf = Buffer.alloc(e.compressedSize);
    const { bytesRead } = await fh.read(buf, 0, buf.length, dataStart(header, e));
    const data = complete(buf.subarray(0, bytesRead), e.compressedSize, e);
    return e.method === 0 ? data : await inflateRaw(data);
  } finally {
    await fh.close();
  }
}

/** The first bytes of an entry (up to about `length`), enough to read an image header. */
export async function readZipEntryStart(filePath: string, e: ZipEntry, length: number): Promise<Buffer> {
  checkEntry(e);
  const fh = await fs.promises.open(filePath, "r");
  try {
    const header = Buffer.alloc(30);
    await fh.read(header, 0, 30, e.offset);
    const buf = Buffer.alloc(Math.min(length, e.compressedSize));
    const { bytesRead } = await fh.read(buf, 0, buf.length, dataStart(header, e));
    const data = buf.subarray(0, bytesRead);
    // Z_SYNC_FLUSH: return what a cut-off stream holds instead of failing.
    return e.method === 0 ? data : await inflateRaw(data, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
  } finally {
    await fh.close();
  }
}

export function readZipEntrySync(filePath: string, e: ZipEntry): Buffer {
  checkEntry(e);
  const fd = fs.openSync(filePath, "r");
  try {
    const data = complete(readSync(fd, dataStart(readSync(fd, e.offset, 30), e), e.compressedSize), e.compressedSize, e);
    return e.method === 0 ? data : zlib.inflateRawSync(data);
  } finally {
    fs.closeSync(fd);
  }
}
