"use client";

/**
 * Edit the selected books together. Every field starts as "leave as is"; only what is changed here
 * is written, in one step that Undo puts back exactly.
 */

import * as React from "react";
import { ChevronDown, Minus } from "lucide-react";
import { GlassModal } from "@/components/ui/glass-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { NumberStepper } from "@/components/ui/number-stepper";
import { SegmentedControl } from "@/components/ui/segmented-control";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { sectionNavItems, type NavView, type Section } from "@/components/sidebar/app-sidebar";
import type { MockItem } from "@/lib/mock-data";
import { cn } from "@/lib/utils";
import { GENRE_TAXONOMY, type BulkEditRequest, type LibraryOverview } from "@shared/library/types";
import { planVolumes, type NumberingMode } from "@shared/library/volumes";

interface BulkEditModalProps {
  open: boolean;
  onClose: () => void;
  /** Selected books in the order they are shown, which is the order volumes are numbered in. */
  items: MockItem[];
  section: Section;
  overview: LibraryOverview;
  onApply: (req: BulkEditRequest) => void;
}

/** The value every book shares, or null when they differ. */
function shared<T>(values: readonly T[]): T | null {
  return values.length > 0 && values.every((v) => v === values[0]) ? values[0] : null;
}

const KEEP = "keep";

function Picker({ label, value, options, onChange }: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" size="sm" className="min-w-32 justify-between" aria-label={label}>
          {options.find((o) => o.value === value)?.label}
          <ChevronDown strokeWidth={2} />
        </Button>
      </DropdownMenuTrigger>
      {/* Above the modal's own layer. */}
      <DropdownMenuContent align="end" className="z-[110] min-w-40">
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((o) => <DropdownMenuRadioItem key={o.value} value={o.value}>{o.label}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BulkEditForm({ onClose, items, section, overview, onApply }: Omit<BulkEditModalProps, "open">) {
  const [author, setAuthor] = React.useState("");
  const [series, setSeries] = React.useState("");
  const [clearSeries, setClearSeries] = React.useState(false);
  const [numbering, setNumbering] = React.useState<NumberingMode>("order");
  const [start, setStart] = React.useState(1);
  const [genreEdits, setGenreEdits] = React.useState<Record<string, "add" | "remove">>({});
  const [toSection, setToSection] = React.useState<Section | typeof KEEP>(KEEP);
  const [toView, setToView] = React.useState<string>(KEEP);

  const commonAuthor = shared(items.map((i) => i.author));
  const seriesNames = items.map((i) => overview[i.filePath]?.series?.name ?? "");
  const commonSeries = shared(seriesNames);
  const anySeries = seriesNames.some(Boolean);

  const genreCount = React.useMemo(() => {
    const m = new Map<string, number>();
    for (const i of items) for (const g of overview[i.filePath]?.genres ?? []) m.set(g, (m.get(g) ?? 0) + 1);
    return m;
  }, [items, overview]);
  const genres = React.useMemo(
    () => [...new Set<string>([...genreCount.keys(), ...GENRE_TAXONOMY])].sort((a, b) => a.localeCompare(b)),
    [genreCount],
  );

  const cycleGenre = (g: string) =>
    setGenreEdits((prev) => {
      const n = genreCount.get(g) ?? 0;
      // On none: add. On all: remove. On some: add to all, then remove from all, then leave.
      const order: (undefined | "add" | "remove")[] = n === 0 ? [undefined, "add"] : n === items.length ? [undefined, "remove"] : [undefined, "add", "remove"];
      const next = order[(order.indexOf(prev[g]) + 1) % order.length];
      const rest = { ...prev };
      delete rest[g];
      return next ? { ...rest, [g]: next } : rest;
    });

  const name = series.trim();
  const numbers = React.useMemo(
    () => (name ? planVolumes(items, numbering, start, (fp) => overview[fp]?.series?.number ?? null) : null),
    [name, items, numbering, start, overview],
  );

  const targetSection = toSection === KEEP ? section : toSection;
  const addGenres = Object.keys(genreEdits).filter((g) => genreEdits[g] === "add");
  const removeGenres = Object.keys(genreEdits).filter((g) => genreEdits[g] === "remove");
  const changed = !!author.trim() || !!name || clearSeries || addGenres.length > 0 || removeGenres.length > 0 || toSection !== KEEP || toView !== KEEP;
  const books = `${items.length} ${items.length === 1 ? "book" : "books"}`;

  const apply = () => {
    if (!changed) return;
    onApply({
      ids: items.map((i) => i.id),
      ...(author.trim() ? { author: author.trim() } : {}),
      ...(name ? { series: { name, numbers: numbers ?? {} } } : clearSeries ? { series: { name: null } } : {}),
      ...(addGenres.length ? { addGenres } : {}),
      ...(removeGenres.length ? { removeGenres } : {}),
      ...(toSection !== KEEP ? { section: toSection } : {}),
      ...(toView !== KEEP ? { view: toView } : {}),
    });
    onClose();
  };
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      apply();
    }
  };

  return (
    <>
      <GlassModal.Body className="flex flex-col gap-6 pt-1">
        <ListGroup>
          <ListRow label="Author">
            <Input
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              onKeyDown={onEnter}
              aria-label="Author"
              placeholder={commonAuthor ?? "Several authors"}
              className="w-72"
            />
          </ListRow>
          <ListRow label="Series">
            {clearSeries ? (
              <span className="text-sm text-label-secondary">Will be removed</span>
            ) : (
              <Input
                value={series}
                onChange={(e) => setSeries(e.target.value)}
                onKeyDown={onEnter}
                aria-label="Series"
                placeholder={commonSeries === null ? "Several series" : commonSeries || "None"}
                className="w-72"
              />
            )}
            {anySeries && !name && (
              <Button variant="ghost" size="sm" onClick={() => setClearSeries((v) => !v)}>
                {clearSeries ? "Keep" : "Remove"}
              </Button>
            )}
          </ListRow>
          {name && (
            <ListRow
              label="Volume numbers"
              description={
                <span className="block max-h-24 overflow-y-auto pr-2">
                  {items.map((i) => (
                    <span key={i.id} className="flex gap-2">
                      <span className="w-8 shrink-0 text-right tabular-nums">{numbers?.[i.id] ?? "–"}</span>
                      <span className="truncate">{i.title}</span>
                    </span>
                  ))}
                </span>
              }
              className="items-start"
            >
              <div className="flex flex-col items-end gap-2">
                <SegmentedControl
                  size="sm"
                  aria-label="Volume numbers"
                  value={numbering}
                  onValueChange={setNumbering}
                  options={[{ value: "order", label: "In order" }, { value: "titles", label: "From titles" }, { value: "keep", label: "Keep" }]}
                />
                {numbering === "order" && (
                  <span className="flex items-center gap-2 text-xs text-label-secondary">
                    Start at
                    <NumberStepper value={start} onValueChange={setStart} min={0} max={9999} label="First volume" />
                  </span>
                )}
              </div>
            </ListRow>
          )}
        </ListGroup>

        <ListGroup>
          <ListRow label="Section">
            <Picker
              label="Section"
              value={toSection}
              onChange={(v) => {
                setToSection(v as Section | typeof KEEP);
                setToView(KEEP);
              }}
              options={[{ value: KEEP, label: "Leave as is" }, { value: "books", label: "Books" }, { value: "comic", label: "Comics" }]}
            />
          </ListRow>
          <ListRow label="Shelf">
            <Picker
              label="Shelf"
              value={toView}
              onChange={setToView}
              options={[{ value: KEEP, label: "Leave as is" }, ...sectionNavItems[targetSection].map((n: { id: NavView; label: string }) => ({ value: n.id, label: n.label }))]}
            />
          </ListRow>
        </ListGroup>

        <section aria-label="Genres">
          <h3 className="px-1 text-headline text-label">Genres</h3>
          <p className="mt-0.5 px-1 text-xs text-label-secondary">Click to add to every selected book, or to remove. A dash means only some have it.</p>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {genres.map((g) => {
              const n = genreCount.get(g) ?? 0;
              const edit = genreEdits[g];
              const on = edit === "add" || (!edit && n === items.length);
              const some = !edit && n > 0 && n < items.length;
              return (
                <button
                  key={g}
                  type="button"
                  aria-pressed={some ? "mixed" : on}
                  onClick={() => cycleGenre(g)}
                  className={cn(
                    "focus-ring pressable inline-flex h-7 items-center gap-1 rounded-full px-3 text-xs font-medium",
                    on ? "bg-brand text-brand-fg" : some ? "bg-brand/15 text-brand" : "bg-fill-tertiary text-label-secondary hover:bg-fill-secondary hover:text-label",
                    edit === "remove" && "line-through",
                  )}
                >
                  {some && <Minus className="size-3" strokeWidth={2.5} />}
                  {g}
                </button>
              );
            })}
          </div>
        </section>
      </GlassModal.Body>
      <GlassModal.Footer>
        <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
        <Button size="sm" onClick={apply} disabled={!changed}>Change {books}</Button>
      </GlassModal.Footer>
    </>
  );
}

export function BulkEditModal({ open, ...form }: BulkEditModalProps) {
  const n = form.items.length;
  return (
    <GlassModal
      open={open}
      onClose={form.onClose}
      width={620}
      title={`Edit ${n} ${n === 1 ? "book" : "books"}`}
      subtitle="Fields you leave alone keep each book’s own value."
    >
      <BulkEditForm {...form} />
    </GlassModal>
  );
}
