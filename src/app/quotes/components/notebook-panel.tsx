"use client";

/** Beside the notebook: a passage as a card to share, and every way to take the notes along. */

import * as React from "react";
import { notesToMarkdown } from "@shared/notes/format";
import type { NoteItem, NotesExportFormat } from "@shared/notes/types";
import { DigestModal } from "@/components/companion/DigestModal";
import { useLibrary } from "@/components/shell/library-context";
import { SidePanel } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import type { MockItem } from "@/lib/mock-data";
import { book } from "@/lib/book/bridge";
import { plural } from "@/lib/stats/format";
import { ShareCard } from "./share-card";

const FILES: { format: NotesExportFormat; label: string }[] = [
  { format: "markdown", label: "Markdown" },
  { format: "csv", label: "CSV" },
  { format: "json", label: "JSON" },
];

export function NotebookPanel({ about, card, hasNotes }: {
  /** The one book shown, or null for the whole library. */
  about: MockItem | null;
  /** The passage on the card. */
  card: NoteItem | null;
  hasNotes: boolean;
}) {
  const { toast, read } = useLibrary();
  const [digest, setDigest] = React.useState<"closed" | "open" | "closing">("closed");
  const filePath = about?.filePath;
  const say = (message: string, tone?: "danger") => toast({ id: "notebook", message, ...(tone ? { tone } : {}) });

  // Unmounted after its exit: closing stops a running job, reopening starts from today's notes.
  React.useEffect(() => {
    if (digest !== "closing") return;
    const id = setTimeout(() => setDigest("closed"), 260);
    return () => clearTimeout(id);
  }, [digest]);

  const save = async (format: NotesExportFormat) => {
    try {
      const r = await book.exportNotes({ format, ...(filePath ? { filePath } : {}) });
      if (r.saved) say(`Saved ${plural(r.count ?? 0, "note")}`);
      else if (r.count === 0) say("There is nothing to save yet");
    } catch {
      say("Couldn't write the file", "danger");
    }
  };
  const copy = async () => {
    try {
      const items = await book.notes(filePath);
      if (items.length === 0) return say("There is nothing to copy yet");
      await navigator.clipboard.writeText(notesToMarkdown(items));
      say(`Copied ${plural(items.length, "note")}`);
    } catch {
      say("Couldn't copy the notes", "danger");
    }
  };

  return (
    <SidePanel label="Share and export">
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-7 p-5">
          <section>
            <h2 className="mb-2 text-section">Share a quote</h2>
            {card
              ? <ShareCard content={{ text: card.text, bookTitle: card.bookTitle, author: card.author, ...(card.color ? { color: card.color } : {}) }} />
              : <p className="text-sm text-label-secondary">Highlight a passage or save a quote while you read, and it turns into a card here.</p>}
          </section>
          <section>
            <h2 className="text-section">Take your notes with you</h2>
            <p className="mb-2.5 text-xs text-label-secondary">{about ? `Everything saved in ${about.title}.` : "Everything saved in every book."}</p>
            <div className="grid grid-cols-2 gap-2">
              {FILES.map((f) => <Button key={f.format} variant="secondary" size="sm" disabled={!hasNotes} onClick={() => void save(f.format)}>{f.label}</Button>)}
              <Button variant="secondary" size="sm" disabled={!hasNotes} onClick={() => void copy()}>Copy all</Button>
            </div>
          </section>
          {about && hasNotes && (
            <section>
              <h2 className="text-section">Digest</h2>
              <p className="mb-2.5 text-xs text-label-secondary">The themes and takeaways in what you saved, found by AI.</p>
              <Button variant="secondary" size="sm" className="w-full" onClick={() => setDigest("open")}>Make a digest</Button>
            </section>
          )}
        </div>
      </ScrollArea>
      {about && digest !== "closed" && (
        <DigestModal
          key={about.filePath}
          open={digest === "open"}
          onClose={() => setDigest("closing")}
          filePath={about.filePath}
          bookTitle={about.title}
          onReveal={(ref) => read(about, { reveal: ref })}
        />
      )}
    </SidePanel>
  );
}
