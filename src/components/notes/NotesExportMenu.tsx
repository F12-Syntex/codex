"use client";

/**
 * Copy or export notes. "This book" and "Whole library" both write through the native save
 * dialog in main; "Copy as Markdown" uses the same formatter as the Markdown file.
 */

import * as React from "react";
import { Braces, ClipboardCopy, FileText, Sheet, Share } from "@/components/icons";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { notesToMarkdown } from "@shared/notes/format";
import type { NotesExportFormat } from "@shared/notes/types";
import { book } from "@/lib/book/bridge";

const FILES: { format: NotesExportFormat; label: string; icon: React.ReactNode }[] = [
  { format: "markdown", label: "Markdown file…", icon: <FileText strokeWidth={1.75} /> },
  { format: "csv", label: "CSV spreadsheet…", icon: <Sheet strokeWidth={1.75} /> },
  { format: "json", label: "JSON file…", icon: <Braces strokeWidth={1.75} /> },
];

export function NotesExportMenu({ filePath, onMessage, trigger }: {
  /** The book of this window; without it only the whole library is offered. */
  filePath?: string;
  /** One line for the window's toast. */
  onMessage: (text: string) => void;
  trigger?: React.ReactElement;
}) {
  const copy = async (fp?: string) => {
    try {
      const items = await book.notes(fp);
      if (items.length === 0) return onMessage("Nothing to copy yet");
      await navigator.clipboard.writeText(notesToMarkdown(items));
      onMessage(`Copied ${items.length} ${items.length === 1 ? "entry" : "entries"} as Markdown`);
    } catch {
      onMessage("Couldn’t copy the notes");
    }
  };
  const save = async (format: NotesExportFormat, fp?: string) => {
    try {
      const r = await book.exportNotes({ format, ...(fp ? { filePath: fp } : {}) });
      if (r.saved) onMessage(`Exported ${r.count} ${r.count === 1 ? "entry" : "entries"}`);
      else if (r.count === 0) onMessage("Nothing to export yet");
    } catch {
      onMessage("Couldn’t write the file");
    }
  };
  const section = (fp?: string) => (
    <>
      <DropdownMenuItem onSelect={() => void copy(fp)}><ClipboardCopy strokeWidth={1.75} />Copy as Markdown</DropdownMenuItem>
      {FILES.map((f) => (
        <DropdownMenuItem key={f.format} onSelect={() => void save(f.format, fp)}>{f.icon}{f.label}</DropdownMenuItem>
      ))}
    </>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {trigger ?? (
          <Button variant="secondary" size="sm" shape="pill"><Share className="size-3.5" strokeWidth={1.75} />Export</Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onKeyDown={(e) => e.stopPropagation()}>
        {filePath && (
          <>
            <DropdownMenuLabel>This book</DropdownMenuLabel>
            {section(filePath)}
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuLabel>Whole library</DropdownMenuLabel>
        {section()}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
