"use client";

/** Home: Continue, Next in series and Recently added, across books and comics. */

import * as React from "react";
import { BookOpen, ChevronLeft, ChevronRight, Flame, Plus } from "lucide-react";
import { buildHome, type SeriesRef } from "@shared/library/home";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { ProgressRing } from "@/components/ui/progress-ring";
import { ScrollArea } from "@/components/ui/scroll-area";
import { BlurFade, blurFadeDelay } from "@/components/ui/blur-fade";
import type { NavView, Section } from "@/components/sidebar/app-sidebar";
import type { MockItem } from "@/lib/mock-data";
import type { CoverStyle } from "@/lib/theme";
import { hasRpc } from "@/lib/ai/rpc";
import { libraryAI } from "@/lib/library/bridge";
import { useShelvesContext, type ShelfBook } from "@/lib/library/useShelves";
import { plural } from "@/lib/stats/format";
import { useStatsOverview } from "@/lib/stats/useStats";
import { cn } from "@/lib/utils";
import { Welcome } from "@/components/library/welcome";
import { BookCard } from "./book-card";
import { ContinueCard, ItemContextMenu, progressCaption, type ReadingProgress } from "./content-grid";

interface HomePageProps {
  coverStyle: CoverStyle;
  showFormatBadge: boolean;
  readingProgress: ReadingProgress;
  seriesOf: (filePath: string) => SeriesRef | undefined;
  onImport: () => void;
  onOpenStats: () => void;
  onOpenItem: (item: MockItem) => void;
  onViewDetails: (item: MockItem) => void;
  onMoveItem: (id: number, view: NavView) => void;
  onDeleteItem: (id: number) => void;
  onTransferItem: (id: number, section: Section) => void;
}

/**
 * Series found from titles and file names, for volumes the user hasn't grouped yet. Groups they
 * dismissed are already left out by main.
 */
function useDetectedSeries(bookCount: number, seriesOf: HomePageProps["seriesOf"]): (filePath: string) => SeriesRef | undefined {
  const [detected, setDetected] = React.useState<ReadonlyMap<string, SeriesRef>>(new Map());
  React.useEffect(() => {
    if (!hasRpc()) return;
    let alive = true;
    libraryAI
      .detectSeries()
      .then((groups) => {
        if (alive) setDetected(new Map(groups.flatMap((g) => g.volumes.map((v) => [v.filePath, { name: g.name, number: v.number }] as const))));
      })
      .catch((e) => console.error("[home] could not detect series", e));
    return () => {
      alive = false;
    };
  }, [bookCount, seriesOf]);
  return React.useCallback((fp) => seriesOf(fp) ?? detected.get(fp), [seriesOf, detected]);
}

/** One titled shelf that scrolls sideways; the arrows appear only when it overflows. */
function HomeRow({ title, children }: { title: string; children: React.ReactNode }) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [edge, setEdge] = React.useState({ start: true, end: true });

  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const next = { start: el.scrollLeft <= 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 };
      setEdge((cur) => (cur.start === next.start && cur.end === next.end ? cur : next));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [children]);

  const page = (dir: 1 | -1) => {
    const el = ref.current;
    if (!el) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: dir * el.clientWidth * 0.8, behavior: reduce ? "auto" : "smooth" });
  };

  return (
    <section aria-label={title} className="mt-8 first:mt-0">
      <div className="flex h-8 items-center gap-1 px-8">
        <h2 className="text-title flex-1 font-display text-label">{title}</h2>
        {!(edge.start && edge.end) && (
          <>
            <Button variant="ghost" size="icon-sm" aria-label={`Scroll ${title} back`} disabled={edge.start} onClick={() => page(-1)}>
              <ChevronLeft strokeWidth={2} />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label={`Scroll ${title} forward`} disabled={edge.end} onClick={() => page(1)}>
              <ChevronRight strokeWidth={2} />
            </Button>
          </>
        )}
      </div>
      {/* Vertical padding leaves room for the covers' lift and shadow inside the clip. */}
      <div ref={ref} className="flex snap-x scroll-px-8 gap-6 overflow-x-auto px-8 pt-4 pb-6 [scrollbar-width:none]">
        {children}
      </div>
    </section>
  );
}

/** Today's reading against the daily goal, and the streak. Opens Stats. */
function TodayButton({ onClick }: { onClick: () => void }) {
  const { data } = useStatsOverview();
  if (!data) return null;
  const minutes = Math.floor(data.todaySeconds / 60);
  const { current, readToday } = data.streak;
  const done = minutes >= data.goalMinutes;
  return (
    <button
      type="button"
      onClick={onClick}
      title="Open Stats"
      className="focus-ring pressable flex h-9 items-center gap-2.5 rounded-full px-2.5 text-sm text-label-secondary tabular-nums transition-colors duration-150 hover:bg-fill-tertiary hover:text-label"
    >
      <ProgressRing value={minutes / data.goalMinutes} size={20} stroke={3} aria-hidden />
      <span>{done ? `Goal reached, ${minutes} min today` : `${minutes} of ${data.goalMinutes} min today`}</span>
      {current > 0 && (
        <span className="flex items-center gap-1">
          <Flame aria-hidden className={cn("size-4", readToday ? "text-brand" : "text-label-tertiary")} strokeWidth={2} />
          {plural(current, "day")}
          <span className="sr-only"> in a row</span>
        </span>
      )}
    </button>
  );
}

export function HomePage({
  coverStyle,
  showFormatBadge,
  readingProgress,
  seriesOf,
  onImport,
  onOpenStats,
  onOpenItem,
  onViewDetails,
  onMoveItem,
  onDeleteItem,
  onTransferItem,
}: HomePageProps) {
  const shelves = useShelvesContext();
  const facts = shelves?.facts;
  const seriesFor = useDetectedSeries(facts?.length ?? 0, seriesOf);
  const rows = React.useMemo(() => buildHome(facts ?? [], seriesFor), [facts, seriesFor]);

  if (!shelves || !facts || facts.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center px-8 pb-24">
        {facts && <Welcome onImport={onImport} />}
        <EmptyState
          icon={<BookOpen strokeWidth={1.5} />}
          title="Your library is empty"
          description="Import books or comics and this page will show what to read next."
          action={
            <Button size="sm" onClick={onImport}>
              <Plus strokeWidth={2.25} />
              Import
            </Button>
          }
        />
      </div>
    );
  }

  const withMenu = (book: ShelfBook, child: React.ReactNode) => (
    <ItemContextMenu
      itemId={book.item.id}
      filePath={book.item.filePath}
      activeView={book.view}
      section={book.section}
      onMove={onMoveItem}
      onDelete={onDeleteItem}
      onTransfer={onTransferItem}
      onViewDetails={() => onViewDetails(book.item)}
    >
      <div onDoubleClick={() => onOpenItem(book.item)} className="h-full cursor-default select-none">{child}</div>
    </ItemContextMenu>
  );

  const cover = (filePath: string, i: number, badge?: string) => {
    const book = shelves.books.get(filePath);
    if (!book) return null;
    const started = book.facts.started || book.facts.shelf === "finished";
    return (
      <BlurFade key={filePath} delay={blurFadeDelay(i)} className="w-38 shrink-0 snap-start">
        {withMenu(
          book,
          <BookCard
            {...book.item}
            coverStyle={coverStyle}
            showFormatBadge={showFormatBadge}
            progress={started ? book.facts.progress / 100 : undefined}
            badge={badge}
          />,
        )}
      </BlurFade>
    );
  };

  const only = rows.continueReading.length === 1;
  return (
    <ScrollArea className="min-h-0 flex-1">
      <header className="flex h-20 items-start gap-6 px-8 pt-6">
        <h1 className="text-large-title flex h-10 min-w-0 flex-1 animate-blur-in items-center text-label">Home</h1>
        <div className="flex h-10 items-center gap-3">
          <TodayButton onClick={onOpenStats} />
          <Button size="sm" onClick={onImport}>
            <Plus strokeWidth={2.25} />
            Import
          </Button>
        </div>
      </header>
      <div className="pb-28">
        {rows.continueReading.length > 0 && (
          <HomeRow title="Continue">
            {rows.continueReading.map((fp, i) => {
              const book = shelves.books.get(fp);
              if (!book) return null;
              return (
                <BlurFade key={fp} delay={blurFadeDelay(i)} className={cn("shrink-0 snap-start", only ? "w-full max-w-3xl" : "w-104")}>
                  {withMenu(
                    book,
                    <ContinueCard
                      item={book.item}
                      coverStyle={coverStyle}
                      pct={book.facts.progress}
                      caption={progressCaption(readingProgress, fp) ?? "Not started"}
                      selected={false}
                      onResume={() => onOpenItem(book.item)}
                    />,
                  )}
                </BlurFade>
              );
            })}
          </HomeRow>
        )}
        {rows.nextInSeries.length > 0 && (
          <HomeRow title="Next in series">{rows.nextInSeries.map((n, i) => cover(n.filePath, i, `Vol. ${n.number}`))}</HomeRow>
        )}
        <HomeRow title="Recently added">{rows.recentlyAdded.map((fp, i) => cover(fp, i))}</HomeRow>
      </div>
    </ScrollArea>
  );
}
