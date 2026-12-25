"use client";

/**
 * "AI find": searches the web for the book, then shows what it found beside what the book has. Empty
 * details come ticked; ones that would replace something wait for the reader. Nothing is saved before
 * Save, and the reader's own rating is never touched.
 */

import * as React from "react";
import { Check, Loader2, Search, Sparkles } from "@/components/icons";
import { Cover } from "@/components/shell/cover";
import { useLibrary } from "@/components/shell/library-context";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { Input } from "@/components/ui/input";
import { libraryAI, lookupBook } from "@/lib/library/bridge";
import { errorText } from "@/lib/library/files";
import { fetchCover, mergeBookMeta, readBookMeta } from "@/lib/library/useBookMeta";
import type { MockItem } from "@/lib/mock-data";
import { navigate } from "@/lib/shell/nav";
import { cn } from "@/lib/utils";
import {
  foundChanges, foundTags, nothingFound, ratingLabel, webInfoOf, type FoundChange, type FoundField, type FoundTag,
} from "@shared/library/found";
import type { BookLookupResult } from "@shared/library/types";
import type { DetailFields } from "./edit-details-dialog";

const FIELD: Record<FoundField, string> = { title: "Title", author: "Author", description: "Description", series: "Series", cover: "Cover" };
const tagKey = (t: FoundTag) => `${t.kind}:${t.tag}`;

interface Found {
  result: BookLookupResult;
  changes: FoundChange[];
  tags: FoundTag[];
  /** The picture itself, ready to save. */
  cover: string | null;
}

type State = { step: "searching" } | { step: "failed"; message: string; noKey?: boolean } | { step: "found"; found: Found };

function Tick({ on }: { on: boolean }) {
  return (
    <span aria-hidden className={cn("grid size-5 shrink-0 place-items-center rounded-xs border", on ? "border-brand bg-brand text-brand-fg" : "border-separator-strong")}>
      {on && <Check className="size-3.5" />}
    </span>
  );
}

function ChangeRow({ change, cover, item, on, onToggle }: { change: FoundChange; cover: string | null; item: MockItem; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} onClick={onToggle} className="focus-ring -mx-3 flex w-[calc(100%+1.5rem)] items-start gap-3 rounded-md px-3 py-2.5 text-left hover:bg-fill-tertiary">
      <Tick on={on} />
      <span className="w-22 shrink-0 text-sm text-label-secondary">{FIELD[change.field]}</span>
      {change.field === "cover" ? (
        <span className="flex gap-3">
          {change.from && <span><Cover src={item.cover} title={item.title} className="w-16" /><span className="mt-1 block text-xs text-label-secondary">Now</span></span>}
          <span><Cover src={cover ?? ""} title={item.title} className="w-16" /><span className="mt-1 block text-xs text-label-secondary">Found</span></span>
        </span>
      ) : (
        <span className="min-w-0 flex-1 text-sm text-label">
          <span className="block break-words">{change.to}</span>
          {change.from && <span className="mt-1 line-clamp-2 break-words text-label-secondary">Replaces: {change.from}</span>}
        </span>
      )}
    </button>
  );
}

function Results({ item, found, off, toggle }: { item: MockItem; found: Found; off: ReadonlySet<string>; toggle: (key: string) => void }) {
  const { result, changes, tags, cover } = found;
  const facts = [
    result.status, result.year && `first published ${result.year}`, result.language && `written in ${result.language}`,
  ].filter(Boolean).join(", ");
  return (
    <>
      {(result.rating || facts || result.alternativeNames) && (
        <section aria-label="On the web" className="border-b border-separator pb-4">
          {result.rating && <p className="text-headline text-label">{ratingLabel(result.rating)}</p>}
          {facts && <p className="mt-1 text-sm text-label">{facts.charAt(0).toUpperCase() + facts.slice(1)}</p>}
          {result.alternativeNames && <p className="mt-1 text-sm text-label-secondary">Also known as {result.alternativeNames.join(", ")}</p>}
          <p className="mt-2 text-xs text-label-secondary">Shown on the book’s page under “On the web”. Your own rating stays as it is.</p>
        </section>
      )}
      {changes.length > 0 && (
        <section aria-label="Details" className="py-2">
          {changes.map((c) => <ChangeRow key={c.field} change={c} cover={cover} item={item} on={!off.has(c.field)} onToggle={() => toggle(c.field)} />)}
        </section>
      )}
      {tags.length > 0 && (
        <section aria-label="Tags" className={cn("pt-3", changes.length > 0 && "border-t border-separator")}>
          <h3 className="mb-2 text-sm text-label-secondary">Tags to add</h3>
          <div className="flex flex-wrap gap-1.5">
            {tags.map((t) => {
              const on = !off.has(tagKey(t));
              return (
                <button
                  key={tagKey(t)}
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => toggle(tagKey(t))}
                  className={cn("focus-ring inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm", on ? "bg-fill-secondary font-medium text-label" : "bg-fill-quaternary text-label-secondary line-through")}
                >
                  {on && <Check className="size-3.5 text-brand" />}
                  {t.tag}{t.kind === "warning" && " (content warning)"}
                </button>
              );
            })}
          </div>
        </section>
      )}
      {changes.length === 0 && tags.length === 0 && <p className="py-4 text-base text-label-secondary">Everything else already matches what the web says.</p>}
    </>
  );
}

function Form({ item, onClose, onSave }: { item: MockItem; onClose: () => void; onSave: (id: number, fields: DetailFields) => void }) {
  const { toast } = useLibrary();
  const [query, setQuery] = React.useState(item.title);
  const [state, setState] = React.useState<State>({ step: "searching" });
  const [off, setOff] = React.useState<ReadonlySet<string>>(new Set());
  const [saving, setSaving] = React.useState(false);
  /** The newest search; an older one that finishes late is dropped. */
  const turn = React.useRef(0);

  const search = React.useCallback(async (title: string, again: boolean) => {
    const mine = ++turn.current;
    const current = () => mine === turn.current;
    setState({ step: "searching" });
    try {
      // Another title typed here means the file's own details misled the first search.
      const typed = title !== item.title;
      const filename = item.filePath.split(/[\\/]/).pop();
      const [r, meta, info] = await Promise.all([
        lookupBook({ title, ...(typed ? {} : { author: item.author || undefined, filename }) }, item.filePath, { refresh: again }),
        readBookMeta(item.filePath),
        libraryAI.item(item.filePath),
      ]);
      if (!current()) return;
      if (r.state !== "done" || !r.output) {
        setState({ step: "failed", message: r.error?.message ?? "The search didn’t finish. Try again.", noKey: r.error?.code === "no_api_key" });
        return;
      }
      const result = r.output;
      if (nothingFound(result)) {
        setState({ step: "failed", message: "Couldn’t tell which book this is. Type its title above, with the author if you know it, and search again." });
        return;
      }
      const cover = result.coverUrl ? await fetchCover(result.coverUrl) : null;
      if (!current()) return;
      const changes = foundChanges({ ...result, coverUrl: cover ? result.coverUrl : undefined }, {
        title: item.title, author: item.author, description: meta.description, cover: !!item.cover, series: info.series, tags: info.tags,
      });
      setOff(new Set(changes.filter((c) => !c.on).map((c) => c.field)));
      setState({ step: "found", found: { result, changes, tags: foundTags(result, info), cover } });
    } catch (e) {
      if (current()) setState({ step: "failed", message: errorText(e) });
    }
  }, [item]);

  React.useEffect(() => {
    const first = setTimeout(() => void search(item.title, false), 0);
    const turns = turn;
    return () => {
      clearTimeout(first);
      turns.current++;
    };
  }, [item, search]);

  const toggle = (key: string) => setOff((s) => {
    const next = new Set(s);
    if (!next.delete(key)) next.add(key);
    return next;
  });

  const found = state.step === "found" ? state.found : null;
  const searching = state.step === "searching";
  const web = found && webInfoOf(found.result, 0);
  const picked = found ? found.changes.filter((c) => !off.has(c.field)) : [];
  const tags = found ? found.tags.filter((t) => !off.has(tagKey(t))) : [];
  const canSave = !!found && !saving && (!!web || picked.length > 0 || tags.length > 0);

  const save = async () => {
    if (!found || !canSave) return;
    setSaving(true);
    const has = (f: FoundField) => picked.some((c) => c.field === f);
    const { result } = found;
    const { filePath } = item;
    try {
      const fields: DetailFields = {
        ...(has("title") ? { title: result.title } : {}), ...(has("author") ? { author: result.author } : {}),
        ...(has("cover") && found.cover ? { cover: found.cover } : {}),
      };
      const info = webInfoOf(result, Date.now());
      if (info || has("description")) await mergeBookMeta(filePath, { ...(info ? { web: info } : {}), ...(has("description") ? { description: result.description } : {}) });
      for (const kind of ["genre", "trope", "warning"] as const) {
        const list = tags.filter((t) => t.kind === kind).map((t) => t.tag);
        if (list.length) await libraryAI.addTags(filePath, kind, list, "web");
      }
      if (has("series") && result.series) await libraryAI.applySeries([{ filePath, ...result.series }]);
      if (Object.keys(fields).length) onSave(item.id, fields);
      onClose();
    } catch (e) {
      toast({ id: "ai-find", message: `Couldn’t save all of it. ${errorText(e)}`, tone: "danger" });
      setSaving(false);
    }
  };

  const again = query.trim();
  return (
    <>
      <form
        className="flex shrink-0 gap-2 px-6 pb-4"
        onSubmit={(e) => { e.preventDefault(); if (again && !searching) void search(again, again === item.title); }}
      >
        <Input aria-label="Title to search for" value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} className="min-w-0 flex-1" />
        <Button type="submit" variant="secondary" disabled={!again || searching || saving}><Search />Search again</Button>
      </form>
      <GlassModal.Body>
        {searching && (
          <div role="status" className="grid h-full place-content-center justify-items-center gap-3 text-center">
            <Loader2 className="size-6 animate-spin text-label-secondary" />
            <p className="text-base text-label">Searching the web for this book</p>
            <p className="text-sm text-label-secondary">This can take up to a minute.</p>
          </div>
        )}
        {state.step === "failed" && (
          <div className="grid h-full place-content-center justify-items-center gap-4 text-center">
            <p role="alert" className="max-w-[44ch] text-base text-pretty text-label">{state.message}</p>
            {state.noKey && <Button variant="secondary" size="sm" onClick={() => { onClose(); navigate({ view: "settings" }); }}>Open settings</Button>}
          </div>
        )}
        {found && <Results item={item} found={found} off={off} toggle={toggle} />}
      </GlassModal.Body>
      <GlassModal.Footer>
        <p className="mr-auto min-w-0 truncate text-xs text-label-secondary">
          {found?.result.sources && `From ${found.result.sources.map((s) => s.name).join(", ")}`}
        </p>
        <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
        <Button size="sm" disabled={!canSave} onClick={() => void save()}>{saving && <Loader2 className="animate-spin" />}Save</Button>
      </GlassModal.Footer>
    </>
  );
}

export function AIFindDialog({ item, open, onClose, onSave }: { item: MockItem; open: boolean; onClose: () => void; onSave: (id: number, fields: DetailFields) => void }) {
  return (
    // One height for every step, so the window never jumps.
    <GlassModal open={open} onClose={onClose} width={640} className="h-160" title="AI find" icon={<Sparkles className="mt-1 size-5 text-label-secondary" />}>
      <Form item={item} onClose={onClose} onSave={onSave} />
    </GlassModal>
  );
}
