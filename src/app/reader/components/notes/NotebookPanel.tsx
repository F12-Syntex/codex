"use client";

/**
 * Every highlight, note, quote and bookmark of the book in reading order, in the reader's right
 * column. It stays open while you jump around, so it can be browsed beside the text.
 */

import { useMemo, useState } from "react";
import { Bookmark, Image as ImageIcon, MessageSquareText, Quote, Share, X } from "@/components/icons";
import { filterNotes, groupByChapter, type NoteFilter } from "@shared/notes/format";
import { HIGHLIGHT_COLOR_LABELS, type HighlightColor, type NoteItem } from "@shared/notes/types";
import { ColorSwatches, highlightVar } from "@/components/notes/colors";
import { NotesExportMenu } from "@/components/notes/NotesExportMenu";
import { Button } from "@/components/ui/button";
import { SearchField } from "@/components/ui/search-field";
import { MenuSelect } from "@/components/ui/menu-select";
import { cn } from "@/lib/utils";
import { RightColumn } from "../frame/bits";

const KIND_OPTIONS: { value: NoteFilter["kind"]; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "highlight", label: "Highlights" },
  { value: "note", label: "Notes" },
  { value: "quote", label: "Quotes" },
  { value: "bookmark", label: "Bookmarks" },
];

/** Rows drawn at first; a very large notebook shows the rest on request. */
const PAGE = 300;

export function NotebookPanel({ filePath, items, titles, onJump, onShare, onRemove, onMessage, onClose }: {
  filePath: string;
  /** Null while the first load runs. */
  items: NoteItem[] | null;
  /** Chapter titles as the reader shows them (AI titles, word replacements). */
  titles: Record<number, string>;
  onJump: (item: NoteItem) => void;
  onShare: (item: NoteItem) => void;
  onRemove: (item: NoteItem) => void;
  onMessage: (text: string) => void;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<NoteFilter["kind"]>("all");
  const [color, setColor] = useState<HighlightColor | null>(null);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);

  // Only highlights have a colour, so the colour filter is offered where it can match.
  const colorful = kind === "all" || kind === "highlight" || kind === "note";
  const shown = useMemo(
    () => filterNotes(items ?? [], { kind, color: colorful ? color : null, query }),
    [items, kind, color, colorful, query],
  );
  const groups = useMemo(() => groupByChapter(shown.slice(0, limit)), [shown, limit]);
  const total = items?.length ?? 0;
  const count = (n: number) => `${n} ${n === 1 ? "entry" : "entries"}`;

  return (
    <RightColumn
      title="Notes"
      note={items === null ? "Loading" : shown.length === total ? count(total) : `${shown.length} of ${count(total)}`}
      onClose={onClose}
      closeLabel="Close notes"
      actions={(
        <NotesExportMenu
          filePath={filePath}
          onMessage={onMessage}
          trigger={<Button variant="ghost" size="icon" aria-label="Copy or export notes" title="Copy or export"><Share className="size-5" /></Button>}
        />
      )}
    >
      {total > 0 && (
        <div className="flex shrink-0 flex-col gap-2 border-b border-separator px-5 py-3">
          <SearchField value={query} onChange={setQuery} placeholder="Search your notes" />
          <MenuSelect label="Show" value={kind} onValueChange={setKind} options={KIND_OPTIONS} className="w-full" />
          {colorful && (
            <ColorSwatches
              selected={color}
              onPick={(c) => setColor((cur) => (cur === c ? null : c))}
              label={(name) => `Only ${name.toLowerCase()}`}
              hint="click to clear"
              className="justify-center gap-1"
            />
          )}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {items !== null && shown.length === 0 && (
          <div className="px-2 pt-4">
            <p className="text-headline text-label">{total === 0 ? "Nothing here yet" : "No matches"}</p>
            <p className="mt-1 text-sm text-balance text-label-secondary">
              {total === 0 ? "Select text and pick a colour. Highlights, notes, quotes and bookmarks collect here." : "Try another word or kind."}
            </p>
          </div>
        )}
        {groups.map((g) => (
          <section key={g.chapterIndex} aria-label={titles[g.chapterIndex] || g.title}>
            <h3 className="truncate px-2 pt-4 pb-1 text-section">{titles[g.chapterIndex] || g.title}</h3>
            <ul>
              {g.items.map((n) => (
                <NoteRow key={n.key} item={n} onJump={onJump} onShare={onShare} onRemove={onRemove} />
              ))}
            </ul>
          </section>
        ))}
        {shown.length > limit && (
          <div className="flex justify-center py-3">
            <Button variant="secondary" size="sm" onClick={() => setLimit((l) => l + PAGE * 4)}>Show more</Button>
          </div>
        )}
      </div>
    </RightColumn>
  );
}

const ICONS = { quote: Quote, note: MessageSquareText, bookmark: Bookmark } as const;

function kindLabel(n: NoteItem): string {
  if (n.kind === "highlight") return `${HIGHLIGHT_COLOR_LABELS[n.color ?? "yellow"]} highlight`;
  return n.kind === "quote" ? "Quote" : n.kind === "note" ? "Note" : "Bookmark";
}

function NoteRow({ item, onJump, onShare, onRemove }: {
  item: NoteItem;
  onJump: (n: NoteItem) => void;
  onShare: (n: NoteItem) => void;
  onRemove: (n: NoteItem) => void;
}) {
  const Icon = item.kind === "highlight" ? null : ICONS[item.kind];
  const label = kindLabel(item);
  const passage = item.text || "This page";
  return (
    <li className="group relative rounded-md transition-colors duration-150 focus-within:bg-fill-tertiary hover:bg-fill-secondary">
      <button
        type="button"
        data-note={item.key}
        onClick={() => onJump(item)}
        title={`${label}: go to the passage`}
        className="focus-ring flex w-full items-stretch gap-2.5 rounded-md px-2 py-2 text-left"
      >
        <span className="flex w-4 shrink-0 justify-center pt-0.5" aria-hidden>
          {Icon
            ? <Icon className={cn("size-3.5 text-label-secondary", item.kind === "bookmark" && "text-brand")} strokeWidth={1.75} />
            : <span className="w-1 self-stretch rounded-full" style={{ background: highlightVar(item.color ?? "yellow") }} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="sr-only">{label}. </span>
          <span className={cn("line-clamp-4 text-sm", item.kind === "note" || item.kind === "bookmark" ? "text-label-secondary" : "text-label")}>{passage}</span>
          {item.note && <span className="mt-1 line-clamp-6 block rounded-sm bg-fill-quaternary px-2 py-1 text-xs whitespace-pre-line text-label">{item.note}</span>}
        </span>
      </button>
      {/* Row actions sit on their own surface, so they never overprint the passage. */}
      <span className="absolute top-1 right-1 flex rounded-md bg-elevated opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100">
        {(item.kind === "highlight" || item.kind === "quote") && (
          <RowButton label="Share card" onClick={() => onShare(item)}><ImageIcon strokeWidth={1.75} /></RowButton>
        )}
        <RowButton label={`Remove ${item.kind}`} danger onClick={() => onRemove(item)}><X strokeWidth={2} /></RowButton>
      </span>
    </li>
  );
}

function RowButton({ label, danger, onClick, children }: { label: string; danger?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "focus-ring pressable inline-flex size-7 items-center justify-center rounded-md text-label-secondary transition-colors duration-150 hover:bg-fill-secondary [&_svg]:size-4",
        danger ? "hover:text-danger" : "hover:text-label",
      )}
    >
      {children}
    </button>
  );
}
