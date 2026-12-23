/**
 * Cover images on disk. Covers used to be full-size base64 in the `items` table, so every library
 * load read and sent hundreds of MB. They are now JPEG thumbnails in `userData/covers`, named by
 * content hash and served by the `app://` handler; `items.cover` holds the URL.
 *
 * No top-level `electron` import: the resizer is injected (electron/covers.test.ts).
 */

import crypto from "crypto";
import fs from "fs";
import path from "path";
import type { SqlDb } from "./db/sql";

/** Path prefix on `app://.`; same origin as the pages, so the grid can sample cover colours. */
export const COVERS_PREFIX = "/covers/";
const URL_BASE = `app://.${COVERS_PREFIX}`;
/** Widest cover on screen is ~360 px at 2x. */
export const COVER_WIDTH = 800;

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/jpg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };

/** Smaller JPEG of an image, or null to keep the original (already small, or not decodable). */
export type Shrink = (image: Buffer) => Buffer | null;

export class CoverStore {
  constructor(readonly dir: string, private readonly shrink: Shrink) {}

  /** Store a `data:` cover and return its URL. Anything else (a URL, "") is returned unchanged. */
  save(cover: string): string {
    const m = /^data:([^;,]+);base64,/.exec(cover);
    const ext = m && EXT[m[1].toLowerCase()];
    if (!m || !ext) return cover;
    try {
      const original = Buffer.from(cover.slice(m[0].length), "base64");
      const small = this.shrink(original);
      const data = small ?? original;
      const name = `${crypto.createHash("sha256").update(data).digest("hex").slice(0, 32)}.${small ? "jpg" : ext}`;
      const file = path.join(this.dir, name);
      if (!fs.existsSync(file)) {
        fs.mkdirSync(this.dir, { recursive: true });
        fs.writeFileSync(`${file}.tmp`, data);
        fs.renameSync(`${file}.tmp`, file);
      }
      return URL_BASE + name;
    } catch (err) {
      console.warn("[covers] could not store a cover; keeping it inline", err);
      return cover;
    }
  }

  /** Delete a stored cover's file unless another item still uses it. Call after the row changed. */
  release(db: SqlDb, cover: string | null | undefined): void {
    if (!cover?.startsWith(URL_BASE)) return;
    if (db.get("SELECT 1 FROM items WHERE cover = ? LIMIT 1", [cover])) return;
    fs.rmSync(path.join(this.dir, path.basename(cover)), { force: true });
  }

  /**
   * Move inline covers of existing rows to disk, one per turn of the event loop.
   * Resolves to the number moved; an interrupted run continues on the next launch.
   */
  async migrate(db: SqlDb, pauseMs = 20): Promise<number> {
    let moved = 0;
    // Ids only: testing `cover` in SQL would read every inline image in one go.
    for (const { id } of db.all<{ id: number }>("SELECT id FROM items")) {
      const cover = db.get<{ cover: string }>("SELECT cover FROM items WHERE id = ?", [id])?.cover;
      if (cover?.startsWith("data:")) {
        const url = this.save(cover);
        // `AND cover = ?`: the user may have changed it meanwhile.
        if (url !== cover) {
          db.run("UPDATE items SET cover = ? WHERE id = ? AND cover = ?", [url, id, cover]);
          moved++;
        }
        await new Promise((r) => setTimeout(r, pauseMs));
      }
    }
    return moved;
  }
}
