"use client";

/** A footnote, read in place: opens over its marker, with a way to the note itself. */

import { useMemo } from "react";
import { Popover } from "radix-ui";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { stopNavKeys } from "../chrome";

export interface NoteView {
  /** Viewport rect of the marker. */
  rect: DOMRect;
  label: string;
  /** Sanitized html, one entry per paragraph. */
  html: string[];
}

interface NotePopoverProps {
  note: NoteView;
  fontFamily: string;
  /** A click inside the note (it may hold links of its own). */
  onContentClick: (e: React.MouseEvent) => void;
  onGoToNote: () => void;
  onClose: () => void;
}

export function NotePopover({ note, fontFamily, onContentClick, onGoToNote, onClose }: NotePopoverProps) {
  const reduce = useReducedMotion();
  const anchor = useMemo(() => ({ current: { getBoundingClientRect: () => note.rect } }), [note.rect]);
  // "1", "[12]" → Note 1, Note 12; "*" says nothing on its own.
  const number = /[\p{L}\p{N}]+/u.exec(note.label)?.[0];

  return (
    <Popover.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Popover.Anchor virtualRef={anchor} />
      <Popover.Portal>
        <Popover.Content
          asChild
          side="top"
          sideOffset={8}
          collisionPadding={12}
          onKeyDown={stopNavKeys}
          // Focus the note, not its ✕ (no focus ring until the reader tabs in).
          onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus({ preventScroll: true }); }}
          onCloseAutoFocus={(e) => e.preventDefault()}
          aria-label={number ? `Note ${number}` : "Note"}
        >
          <motion.div
            data-note-popover
            className="glass-thick z-[90] flex max-h-[min(20rem,var(--radix-popover-content-available-height))] w-80 flex-col overflow-hidden rounded-xl text-label outline-none"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 32 }}
          >
            <div className="flex shrink-0 items-center gap-2 pt-2.5 pr-2.5 pl-4">
              <span className="flex-1 text-xs font-medium text-label-secondary">{number ? `Note ${number}` : "Note"}</span>
              <Popover.Close asChild>
                <Button variant="ghost" size="icon-xs" aria-label="Close note"><X /></Button>
              </Popover.Close>
            </div>
            <div className="reader-note min-h-0 flex-1 space-y-2 overflow-y-auto px-4 pt-1 pb-3 text-base leading-relaxed select-text" style={{ fontFamily }} onClick={onContentClick}>
              {note.html.map((h, i) => <div key={i} dangerouslySetInnerHTML={{ __html: h }} />)}
            </div>
            <div className="shrink-0 border-t border-separator p-1.5">
              <Button variant="ghost" size="sm" className="w-full" onClick={onGoToNote}>
                Go to note
                <ArrowRight strokeWidth={1.75} />
              </Button>
            </div>
          </motion.div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
