/** `voice_cast` reads and writes. */

import type { SqlDb } from "../db/sql";
import type { CastMember, VoiceAge, VoiceGender } from "../shared/speech/types";

interface Row {
  name_key: string;
  name: string;
  entity_id: string | null;
  gender: string;
  age: string;
  voice: string;
  pitch: number;
  pinned: number;
}

export function listCast(db: SqlDb, filePath: string): CastMember[] {
  return db.all<Row>("SELECT * FROM voice_cast WHERE file_path = ? ORDER BY rowid", [filePath]).map((r) => ({
    key: r.name_key,
    name: r.name,
    ...(r.entity_id ? { entityId: r.entity_id } : {}),
    gender: r.gender as VoiceGender,
    age: r.age as VoiceAge,
    voice: r.voice,
    pitch: Number(r.pitch),
    pinned: !!r.pinned,
  }));
}

export function saveCast(db: SqlDb, filePath: string, members: readonly CastMember[], now = Date.now()): CastMember[] {
  db.transaction(() => {
    for (const m of members) {
      db.run(
        `INSERT INTO voice_cast (file_path, name_key, name, entity_id, gender, age, voice, pitch, pinned, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (file_path, name_key) DO UPDATE SET
           name = excluded.name, entity_id = excluded.entity_id, gender = excluded.gender, age = excluded.age,
           voice = excluded.voice, pitch = excluded.pitch, pinned = excluded.pinned, updated_at = excluded.updated_at`,
        [filePath, m.key, m.name, m.entityId ?? null, m.gender, m.age, m.voice, m.pitch, m.pinned ? 1 : 0, now],
      );
    }
  });
  return listCast(db, filePath);
}
