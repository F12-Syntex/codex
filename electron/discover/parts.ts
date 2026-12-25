/**
 * Chapters of a download, kept on disk as they arrive: one JSON line each, in `<dir>/<id>.jsonl`. A
 * stopped, failed or interrupted download carries on from here.
 */

import fs from "fs";
import path from "path";

interface Part { url: string; html: string }

export class PartStore {
  constructor(private readonly dir: string) {}

  private file(id: number): string {
    return path.join(this.dir, `${id}.jsonl`);
  }

  /** What has arrived, by address. A line cut short by a crash is skipped. */
  read(id: number): Map<string, string> {
    const out = new Map<string, string>();
    let text: string;
    try {
      text = fs.readFileSync(this.file(id), "utf8");
    } catch {
      return out;
    }
    for (const line of text.split("\n")) {
      if (!line) continue;
      try {
        const p = JSON.parse(line) as Part;
        if (p.url && p.html) out.set(p.url, p.html);
      } catch { /* cut short */ }
    }
    return out;
  }

  /** The line break comes first, so a line cut short earlier can't swallow this one. */
  add(id: number, url: string, html: string): void {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.appendFileSync(this.file(id), `\n${JSON.stringify({ url, html } satisfies Part)}`);
  }

  remove(id: number): void {
    fs.rmSync(this.file(id), { force: true });
  }

  /** Drops files of downloads that are no longer listed. */
  sweep(ids: ReadonlySet<number>): void {
    let names: string[];
    try { names = fs.readdirSync(this.dir); } catch { return; }
    for (const name of names) {
      const id = /^(\d+)\.jsonl$/.exec(name)?.[1];
      if (id && !ids.has(Number(id))) this.remove(Number(id));
    }
  }
}
