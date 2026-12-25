"use client";

/** Title, author, cover and description of a book, typed by hand or looked up online. Nothing is saved before Save. */

import * as React from "react";
import { Globe, Loader2 } from "@/components/icons";
import { Cover } from "@/components/shell/cover";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { Input } from "@/components/ui/input";
import { hasRpc } from "@/lib/ai/rpc";
import { libraryAI, lookupBook } from "@/lib/library/bridge";
import { errorText } from "@/lib/library/files";
import { saveBookMeta, useBookMeta } from "@/lib/library/useBookMeta";
import type { MockItem } from "@/lib/mock-data";
import { normalizeGenre, type BookLookupResult } from "@shared/library/types";

export interface DetailFields {
  title?: string;
  author?: string;
  cover?: string;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-label">{label}</span>
      {children}
    </label>
  );
}

function Form({ item, onClose, onSave }: { item: MockItem; onClose: () => void; onSave: (id: number, fields: DetailFields) => void }) {
  const saved = useBookMeta(item.filePath);
  const [title, setTitle] = React.useState(item.title);
  const [author, setAuthor] = React.useState(item.author ?? "");
  /** null: not touched, so the saved text shows. */
  const [description, setDescription] = React.useState<string | null>(null);
  const [found, setFound] = React.useState<BookLookupResult | null>(null);
  const [cover, setCover] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const alive = React.useRef(true);
  React.useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  const lookUp = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await lookupBook({ title: title.trim() || item.title, author: author.trim() || undefined }, item.filePath);
      if (!alive.current) return;
      if (r.state === "error") throw new Error(r.error?.message ?? "The search didn’t work. Try again.");
      const out = r.state === "done" ? r.output : null;
      if (!out || (!out.description && !out.genres?.length && !out.coverUrl)) throw new Error("Nothing found for this title. Check the spelling and try again.");
      setFound(out);
      if (out.title) setTitle(out.title);
      if (out.author) setAuthor(out.author);
      if (out.description) setDescription(out.description);
      if (out.coverUrl) {
        const local = await window.electronAPI?.installerProxyImage(out.coverUrl).catch(() => null);
        if (alive.current) setCover(local || out.coverUrl);
      }
    } catch (e) {
      if (alive.current) setError(errorText(e));
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const text = description ?? saved?.description ?? "";
  const newTitle = title.trim();
  const newAuthor = author.trim();
  const fields: DetailFields = {
    ...(newTitle && newTitle !== item.title ? { title: newTitle } : {}),
    ...(newAuthor && newAuthor !== (item.author ?? "") ? { author: newAuthor } : {}),
    ...(cover ? { cover } : {}),
  };
  const metaChanged = !!found?.genres?.length || (description !== null && description.trim() !== (saved?.description ?? ""));
  const dirty = Object.keys(fields).length > 0 || metaChanged;

  const save = () => {
    if (!dirty || busy) return;
    if (Object.keys(fields).length > 0) onSave(item.id, fields);
    if (metaChanged) {
      const about = text.trim();
      const genres = found?.genres?.length ? found.genres : saved?.genres;
      void saveBookMeta(item.filePath, { ...(about ? { description: about } : {}), ...(genres?.length ? { genres } : {}) });
    }
    // Looked-up genres the library knows become tags, so filters and collections find the book.
    const tags = [...new Set((found?.genres ?? []).flatMap((g) => normalizeGenre(g) ?? []))];
    if (tags.length && hasRpc()) void libraryAI.addTags(item.filePath, "genre", tags, "web").catch(() => {});
    onClose();
  };

  return (
    <form className="flex min-h-0 flex-1 flex-col" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <GlassModal.Body className="flex gap-6 pt-1">
        <div className="w-36 shrink-0">
          <Cover src={cover ?? item.cover} title={item.title} className="w-36" />
          {cover && <p className="mt-2 text-xs text-label-secondary">New cover</p>}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <Field label="Title"><Input value={title} onChange={(e) => setTitle(e.target.value)} spellCheck={false} /></Field>
          <Field label="Author"><Input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Unknown" spellCheck={false} /></Field>
          <Field label="Description">
            <textarea
              value={text}
              onChange={(e) => setDescription(e.target.value)}
              rows={6}
              className="focus-ring block w-full resize-none rounded-md bg-fill-tertiary px-3 py-2 text-base text-label placeholder:text-label-tertiary"
              placeholder="What the book is about"
            />
          </Field>
          {found && (
            <p className="text-xs text-label-secondary">
              {[
                found.genres?.length && `Kinds: ${found.genres.join(", ")}`,
                found.status && `Status: ${found.status}`,
                found.alternativeNames?.length && `Also known as ${found.alternativeNames.join(", ")}`,
                found.source && `Found on ${found.source}`,
              ].filter(Boolean).join(". ")}. Check it, then save.
            </p>
          )}
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
        </div>
      </GlassModal.Body>
      <GlassModal.Footer>
        <Button type="button" variant="ghost" size="sm" className="mr-auto" onClick={() => void lookUp()} disabled={busy}>
          {busy ? <Loader2 className="animate-spin" /> : <Globe />}
          {busy ? "Looking it up" : "Look it up online"}
        </Button>
        <Button type="button" variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
        <Button type="submit" size="sm" disabled={!dirty || busy}>Save</Button>
      </GlassModal.Footer>
    </form>
  );
}

export function EditDetailsDialog({ item, open, onClose, onSave }: { item: MockItem; open: boolean; onClose: () => void; onSave: (id: number, fields: DetailFields) => void }) {
  return (
    <GlassModal open={open} onClose={onClose} width={640} height={600} title="Edit details">
      <Form item={item} onClose={onClose} onSave={onSave} />
    </GlassModal>
  );
}
