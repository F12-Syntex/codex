import crypto from "crypto";
import fs from "fs";

const EDGE = 64 * 1024;

/**
 * Size plus a hash of the first and last 64 KB. Quick enough for a whole library, and specific
 * enough to recognise a file that was moved or renamed.
 */
export async function fingerprintOf(filePath: string): Promise<{ size: number; mtimeMs: number; fingerprint: string }> {
  const f = await fs.promises.open(filePath, "r");
  try {
    const st = await f.stat();
    const hash = crypto.createHash("sha1").update(`${st.size}:`);
    const buf = Buffer.alloc(EDGE);
    const head = await f.read(buf, 0, EDGE, 0);
    hash.update(buf.subarray(0, head.bytesRead));
    if (st.size > EDGE) {
      const tail = await f.read(buf, 0, EDGE, Math.max(EDGE, st.size - EDGE));
      hash.update(buf.subarray(0, tail.bytesRead));
    }
    return { size: st.size, mtimeMs: Math.round(st.mtimeMs), fingerprint: hash.digest("hex") };
  } finally {
    await f.close();
  }
}

/** Hash of the whole file, for "these two are exactly the same". */
export function contentHash(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash("sha256");
    fs.createReadStream(filePath).on("data", (d) => hash.update(d)).on("error", reject).on("end", () => resolve(hash.digest("hex")));
  });
}
