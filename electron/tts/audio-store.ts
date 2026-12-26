/**
 * Premium speech kept on disk, so hearing a passage again never costs again, also after a restart.
 *
 * One file per passage (named after the hash of voice + text) in `dir`, listed in `speech_audio`.
 * Over the limit, what was listened to longest ago goes first. A missing file is just a miss.
 */

import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { SqlDb } from "../db/sql";
import type { SavedAudio } from "../shared/tts/voices";

export const LIMIT_KEY = "speech:audio:limitMb";
export const DEFAULT_LIMIT_MB = 2048;
const MB = 1024 * 1024;
const EXT = ".mp3";

export interface AudioStore {
  get(voiceId: string, text: string): Promise<Buffer | null>;
  put(voiceId: string, text: string, audio: Buffer): Promise<void>;
  /** Heard again without reading the file: it moves to the back of the line to be removed. */
  touch(voiceId: string, text: string): void;
  stats(): SavedAudio;
  /** Null: keep everything. */
  setLimit(mb: number | null): Promise<SavedAudio>;
  clear(): Promise<SavedAudio>;
  /** Match the list with the files: after a crash, a restored library or a deleted folder. */
  tidy(): Promise<void>;
}

const nameOf = (voiceId: string, text: string) => createHash("sha256").update(`${voiceId}\u0000${text}`).digest("hex");

export function createAudioStore(db: SqlDb, dir: string, now: () => number = Date.now): AudioStore {
  const file = (hash: string) => path.join(dir, hash.slice(0, 2), hash + EXT);
  const total = () => Number(db.get<{ n: number | null }>("SELECT SUM(bytes) AS n FROM speech_audio")?.n ?? 0);
  const forget = (hash: string) => db.run("DELETE FROM speech_audio WHERE hash = ?", [hash]);
  const used = (hash: string) => db.run("UPDATE speech_audio SET used_at = ? WHERE hash = ?", [now(), hash]);
  const limitMb = (): number | null => {
    const raw = db.get<{ value: string }>("SELECT value FROM settings WHERE key = ?", [LIMIT_KEY])?.value;
    if (raw === "none") return null;
    return Number(raw) > 0 ? Number(raw) : DEFAULT_LIMIT_MB;
  };
  const stats = (): SavedAudio => ({ bytes: total(), clips: Number(db.get<{ n: number }>("SELECT COUNT(*) AS n FROM speech_audio")?.n ?? 0), limitMb: limitMb() });

  const makeRoom = async () => {
    const limit = limitMb();
    if (limit === null) return;
    let over = total() - limit * MB;
    if (over <= 0) return;
    for (const row of db.all<{ hash: string; bytes: number }>("SELECT hash, bytes FROM speech_audio ORDER BY used_at, rowid")) {
      if (over <= 0) break;
      forget(row.hash);
      over -= Number(row.bytes);
      await fs.promises.rm(file(row.hash), { force: true }).catch(() => {});
    }
  };

  return {
    stats,
    async get(voiceId, text) {
      const hash = nameOf(voiceId, text);
      if (!db.get("SELECT 1 AS x FROM speech_audio WHERE hash = ?", [hash])) return null;
      try {
        const audio = await fs.promises.readFile(file(hash));
        if (!audio.length) throw new Error("empty");
        used(hash);
        return audio;
      } catch {
        forget(hash);
        return null;
      }
    },
    touch: (voiceId, text) => void used(nameOf(voiceId, text)),
    async put(voiceId, text, audio) {
      const hash = nameOf(voiceId, text);
      const to = file(hash);
      const part = `${to}.${randomUUID()}.part`;
      await fs.promises.mkdir(path.dirname(to), { recursive: true });
      try {
        await fs.promises.writeFile(part, audio);
        await fs.promises.rename(part, to);
      } catch (err) {
        await fs.promises.rm(part, { force: true }).catch(() => {});
        throw err;
      }
      db.run("INSERT OR REPLACE INTO speech_audio (hash, voice, bytes, used_at) VALUES (?, ?, ?, ?)", [hash, voiceId, audio.length, now()]);
      await makeRoom();
    },
    async setLimit(mb) {
      db.run("INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)", [LIMIT_KEY, mb === null ? "none" : String(mb)]);
      await makeRoom();
      return stats();
    },
    async clear() {
      db.run("DELETE FROM speech_audio");
      await fs.promises.rm(dir, { recursive: true, force: true });
      return stats();
    },
    async tidy() {
      // Listed before the folder is read, so a clip saved meanwhile is in neither list's way.
      const listed = new Set(db.all<{ hash: string }>("SELECT hash FROM speech_audio").map((r) => r.hash));
      const started = Date.now();
      const names = await fs.promises.readdir(dir, { recursive: true }).catch(() => [] as string[]);
      const found = new Set<string>();
      for (const name of names) {
        const base = path.basename(name);
        const hash = base.endsWith(EXT) ? base.slice(0, -EXT.length) : null;
        if (hash && listed.has(hash)) { found.add(hash); continue; }
        const at = path.join(dir, name);
        const st = await fs.promises.stat(at).catch(() => null);
        if (st?.isFile() && st.mtimeMs < started - 60_000) await fs.promises.rm(at, { force: true }).catch(() => {});
      }
      for (const hash of listed) if (!found.has(hash) && !fs.existsSync(file(hash))) forget(hash);
      await makeRoom();
    },
  };
}
