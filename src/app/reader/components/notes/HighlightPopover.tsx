"use client";

/** Popover on a highlight (or saved quote): colour, note, copy, share card, remove. */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import { Check, Copy, Image as ImageIcon, Trash2 } from "@/components/icons";
import type { HighlightColor, NoteItem } from "@shared/notes/types";
import { Button } from "@/components/ui/button";
import { ColorSwatches } from "@/components/notes/colors";

const WIDTH = 296;
const GAP = 8;

export function HighlightPopover({ item, rect, onColor, onNote, onShare, onRemove, onClose }: {
  item: NoteItem;
  rect: DOMRect;
  onColor: (c: HighlightColor) => void;
  onNote: (text: string) => void;
  onShare: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const reduce = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState(item.note);
  const [copied, setCopied] = useState(false);
  const [height, setHeight] = useState(180);
  const savedRef = useRef(item.note);
  // Fresher data arrived (edited in the Quotes window): show it, unless the reader is typing.
  const [known, setKnown] = useState(item.note);
  if (known !== item.note) {
    setKnown(item.note);
    if (draft === known) setDraft(item.note);
  }
  useLayoutEffect(() => { savedRef.current = known; }, [known]);

  // The note saves itself when the field loses focus or the popover closes.
  const commit = useCallback(() => {
    const text = draft.trim();
    if (text === savedRef.current.trim()) return;
    savedRef.current = text;
    onNote(text);
  }, [draft, onNote]);
  const close = useCallback(() => { commit(); onClose(); }, [commit, onClose]);
  // A page turn takes the popover away without closing it.
  const commitRef = useRef<(() => void) | null>(null);
  useLayoutEffect(() => { commitRef.current = commit; }, [commit]);
  useLayoutEffect(() => () => commitRef.current?.(), []);
  const remove = () => {
    savedRef.current = draft; // nothing left to save
    onRemove();
  };

  useEffect(() => {
    // Capture + preventDefault: Esc closes this popover and nothing else (conventions §13.9).
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      close();
    };
    const onDown = (e: PointerEvent) => {
      if (panel.current && !panel.current.contains(e.target as Node)) close();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onDown, true);
    };
  }, [close]);

  useLayoutEffect(() => {
    if (panel.current) setHeight(panel.current.offsetHeight);
  }, []);

  const copy = async () => {
    await navigator.clipboard.writeText(item.text).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  const left = Math.max(12, Math.min(rect.left + rect.width / 2 - WIDTH / 2, window.innerWidth - WIDTH - 12));
  const below = rect.bottom + GAP;
  const placeAbove = below + height > window.innerHeight - 12 && rect.top - GAP - height > 12;

  return createPortal(
    <motion.div
      ref={panel}
      role="dialog"
      aria-label={item.kind === "quote" ? "Saved quote" : "Highlight"}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: placeAbove ? 6 : -6, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={reduce ? { duration: 0.12 } : { type: "spring", stiffness: 460, damping: 32 }}
      style={{
        position: "fixed", left, width: WIDTH, transformOrigin: placeAbove ? "bottom center" : "top center",
        ...(placeAbove ? { bottom: window.innerHeight - rect.top + GAP } : { top: Math.min(below, window.innerHeight - height - 12) }),
      }}
      className="glass-menu z-[80] rounded-xl p-2 text-label"
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex h-8 items-center justify-between gap-2 pl-1">
        {item.kind === "highlight" ? (
          <ColorSwatches selected={item.color ?? null} onPick={onColor} label={(name) => `Change to ${name.toLowerCase()}`} />
        ) : (
          <span className="pl-1 text-xs font-medium text-label-secondary">Saved quote</span>
        )}
      </div>
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) close(); }}
        rows={draft ? 3 : 2}
        placeholder="Add a note…"
        aria-label="Note"
        className="focus-ring mt-1.5 block max-h-40 w-full resize-none rounded-md bg-fill-tertiary px-2.5 py-2 text-xs leading-relaxed text-label select-text placeholder:text-label-tertiary"
      />
      <div className="mt-1.5 flex items-center gap-0.5">
        <Button variant="ghost" size="sm" onClick={() => void copy()}>
          {copied ? <Check className="text-success" strokeWidth={2.25} /> : <Copy strokeWidth={1.75} />}
          {copied ? "Copied" : "Copy"}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => { commit(); onShare(); }}><ImageIcon strokeWidth={1.75} />Share card</Button>
        <Button variant="ghost" size="sm" className="ml-auto hover:bg-danger/15 hover:text-danger" onClick={remove}>
          <Trash2 strokeWidth={1.75} />Remove
        </Button>
      </div>
    </motion.div>,
    document.body,
  );
}
