"use client";

/** The year so far: how long you read, when, and the covers you spent it with. */

import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { bookPlane, useBookColor } from "@/lib/shell/book-color";
import { MONTHS_LONG, peakOf, plural, WEEKDAYS_FULL } from "@/lib/stats/format";
import { useYearReview } from "@/lib/stats/useStats";
import { cn } from "@/lib/utils";

/** "186 hours", or minutes in the first hour. */
function amount(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  return hours >= 1 ? plural(hours, "hour") : plural(Math.floor(seconds / 60), "minute");
}

export function StatsHero({ year }: { year: number }) {
  const { byPath, showBook } = useLibrary();
  const { data } = useYearReview(year);
  const covers = (data?.topBooks ?? []).flatMap((b) => byPath.get(b.filePath) ?? []).slice(0, 3);
  const color = useBookColor(covers[0]?.cover);
  const read = !!data && data.seconds >= 60;
  // A best month means something once there is some reading behind it.
  const settled = !!data && data.seconds >= 5 * 3600;

  return (
    <header {...bookPlane(color)} className={cn("-mx-8 flex min-h-70 items-center gap-8 px-8 py-9", color ? "book-plane" : "bg-surface")}>
      <div className="min-w-0 flex-1">
        <h1 className="max-w-[12ch] text-large-title text-label">
          {read ? `${amount(data.seconds)} of reading in ${data.year}` : "Statistics"}
        </h1>
        <p className="mt-2 max-w-[52ch] text-base text-label-secondary">
          {read
            ? <>{plural(data.finished, "book")} finished and {plural(data.pages, "page")} turned.{settled && <> {MONTHS_LONG[peakOf(data.months)]} was your best month, {WEEKDAYS_FULL[peakOf(data.weekdays)]} your best day.</>}</>
            : data && "Your reading time, streak and most read books appear here as you read."}
        </p>
      </div>
      {covers.length > 0 && (
        <div className="flex shrink-0 items-end pr-3">
          {covers.map((b, i) => (
            <button
              key={b.filePath}
              type="button"
              aria-label={`Open ${b.title}`}
              onClick={() => showBook(b)}
              style={{ zIndex: covers.length - i }}
              className={cn(
                "focus-ring relative rounded-sm transition-transform duration-150 ease-apple hover:-translate-y-2 focus-visible:-translate-y-2 motion-reduce:transform-none",
                i > 0 && "-ml-9 hidden @3xl:block",
              )}
            >
              <Cover src={b.cover} title={b.title} className={i === 0 ? "w-35" : "w-29"} />
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
