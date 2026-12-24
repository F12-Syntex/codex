"use client";

import { useEntityMentions } from "@/lib/knowledge/useKnowledge";
import { plural } from "@/lib/stats/format";
import { cn } from "@/lib/utils";
import { useWiki } from "./wiki-context";

/** More bars than this get too thin to read; the latest chapters are kept. */
const MAX_BARS = 10;
const BAR = 170;

/** How often the text names an entry, chapter by chapter, as far as has been read. */
export function MentionsChart({ id, name, first, last }: { id: string; name: string; first: number; last: number }) {
  const { item, requested, chapterNo, chapter } = useWiki();
  const { data } = useEntityMentions(item.filePath, id, requested);
  if (!data || data.total === 0) return null;
  const counts = new Map(data.chapters.map((c) => [c.chapter, c.count]));
  const from = Math.min(first, ...counts.keys());
  const to = Math.max(last, ...counts.keys());
  const bars = Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((i) => chapterNo(i) !== null).slice(-MAX_BARS);
  const max = Math.max(1, ...bars.map((i) => counts.get(i) ?? 0));
  return (
    <section className="min-w-0">
      <h2 className="text-title text-balance text-label">How often {name} is named, by chapter</h2>
      <ol className="mt-4 flex h-62 items-end gap-2.5">
        {bars.map((i, at) => {
          const n = counts.get(i) ?? 0;
          return (
            <li key={i} title={`${chapter(i)?.title ?? `Chapter ${chapterNo(i)}`}: ${plural(n, "time")}`} className="flex min-w-0 flex-1 flex-col items-center">
              <span className="mb-1.5 text-xs font-semibold text-label tabular-nums">{n}</span>
              <span className={cn("block w-full rounded-t-xs", at === bars.length - 1 ? "bg-brand" : "bg-fill")} style={{ height: n ? Math.max(3, (n / max) * BAR) : 0 }} />
              <span className="mt-1.5 text-sm text-label-secondary tabular-nums">{chapterNo(i)}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
