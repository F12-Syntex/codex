"use client";

/**
 * ReaderNotes — everything about highlights and notes that floats over the page: the Notebook
 * panel, the popover on a highlight, the share card and the undo toast. The reader passes its
 * state hooks; this component owns what changing or removing an entry means for each kind.
 */

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";
import type { ParaRef } from "@shared/pipeline/types";
import type { NoteItem } from "@shared/notes/types";
import { useLastHighlightColor } from "@/components/notes/colors";
import { NoticeToast, useNotice } from "@/components/notes/NoticeToast";
import { ShareCardModal } from "@/components/notes/ShareCardModal";
import { book } from "@/lib/book/bridge";
import type { CardContent } from "@/lib/notes/share-card";
import type { Highlights } from "../../hooks/useHighlights";
import type { ReaderAnchors } from "../../hooks/useReaderAnchors";
import type { useBookmarks } from "../../hooks/useBookmarks";
import { HighlightPopover } from "./HighlightPopover";
import { HighlightStyles, type MarkTarget } from "./highlight-marks";
import { NotebookPanel } from "./NotebookPanel";

interface ReaderNotesProps {
  filePath: string;
  title: string;
  author: string;
  titles: Record<number, string>;
  highlights: Highlights;
  anchorsState: ReaderAnchors;
  bookmarkState: ReturnType<typeof useBookmarks>;
  open: boolean;
  onClose: () => void;
  /** Another reader panel is up: the Notebook gives way (one panel at a time). */
  otherPanelOpen: boolean;
  /** The highlight the reader clicked. */
  target: MarkTarget | null;
  onTargetChange: (t: MarkTarget | null) => void;
  onJump: (ref: ParaRef, chapterIndex: number) => void;
}

export function ReaderNotes({
  filePath, title, author, titles, highlights, anchorsState, bookmarkState, open, onClose, otherPanelOpen, target, onTargetChange, onJump,
}: ReaderNotesProps) {
  const [items, setItems] = useState<NoteItem[] | null>(null);
  const [version, setVersion] = useState(0);
  const [card, setCard] = useState<CardContent | null>(null);
  const [, setLastColor] = useLastHighlightColor();
  const { notice, show, hide } = useNotice();
  const { anchors, comments } = anchorsState;
  const { bookmarks } = bookmarkState;
  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  // One list, joined in main; read only while something shows it, and again when its inputs change.
  const active = open || target !== null;
  useEffect(() => {
    if (!active) return;
    let alive = true;
    book.notes(filePath).then(
      (list) => alive && setItems(list),
      (err) => {
        console.warn("[reader] loading the notebook failed", err);
        if (alive) setItems((cur) => cur ?? []);
      },
    );
    return () => { alive = false; };
  }, [active, filePath, highlights.items, anchors, comments, bookmarks, version]);

  useEffect(() => {
    if (open && otherPanelOpen) onClose();
  }, [open, otherPanelOpen, onClose]);

  const share = (n: NoteItem) => {
    onTargetChange(null);
    setCard({ text: n.text, bookTitle: title, author: author === "Unknown Author" ? "" : author, ...(n.color ? { color: n.color } : {}) });
  };

  const setNote = async (n: NoteItem, text: string) => {
    // The list isn't read again once the popover is gone, so it has to know about the note itself.
    setItems((cur) => cur?.map((x) => (x.key === n.key ? { ...x, note: text } : x)) ?? cur);
    try {
      // The note of a multi-paragraph highlight lives on its first row.
      if (n.kind === "highlight") await highlights.update([n.ids[0]], { text });
      else if (n.kind === "quote") await window.electronAPI?.quotesUpdate(n.ids[0], { note: text });
      refresh();
    } catch {
      show({ text: "Couldn’t save the note" });
    }
  };

  const remove = async (n: NoteItem) => {
    onTargetChange(null);
    const id = n.ids[0];
    try {
      if (n.kind === "highlight") {
        const rows = await highlights.remove(n.ids);
        show({ text: "Highlight removed", undo: () => void highlights.restore(rows) });
      } else if (n.kind === "note") {
        const row = comments.find((c) => c.id === id);
        await anchorsState.deleteComment(id);
        show({ text: "Note removed", ...(row ? { undo: () => void anchorsState.addComment({ filePath, chapterId: row.chapterId, paraId: row.paraId }, row.text, row.quote) } : {}) });
      } else if (n.kind === "bookmark") {
        const row = bookmarks.find((b) => b.id === id);
        const anchor = bookmarkState.anchorOf.get(String(id));
        bookmarkState.removeBookmark(id);
        show({ text: "Bookmark removed", ...(row ? { undo: () => void bookmarkState.restoreBookmark(row, anchor) } : {}) });
      } else {
        const api = window.electronAPI;
        const row = (await api?.quotesGet(filePath))?.find((q) => q.id === id);
        const anchor = anchors.find((a) => a.kind === "quote" && a.refId === String(id));
        await api?.quotesDelete(id);
        await anchorsState.deleteAnchor("quote", String(id));
        const undo = async () => {
          if (!api || !row) return;
          const back = await api.quotesAdd(row.filePath, row.chapterIndex, row.paragraphIndex, row.text, row.chapterTitle, row.bookTitle);
          await api.quotesUpdate(back.id, { speaker: row.speaker, kind: row.kind, note: row.note, aiEnhanced: row.aiEnhanced });
          if (anchor) await anchorsState.setAnchor({ ...anchor, refId: String(back.id) });
          refresh();
        };
        show({ text: "Quote removed", ...(row ? { undo: () => void undo() } : {}) });
      }
      refresh();
    } catch {
      show({ text: "Couldn’t remove it" });
    }
  };

  const picked = target ? items?.find((n) => n.marks.includes(target.mark)) : undefined;

  return (
    <>
      <HighlightStyles />
      <AnimatePresence>
        {open && !otherPanelOpen && (
          <NotebookPanel
            key="notebook"
            filePath={filePath}
            items={items}
            titles={titles}
            onJump={(n) => {
              if (n.ref) onJump(n.ref, n.chapterIndex);
              else show({ text: "This passage is no longer in the book" });
            }}
            onShare={share}
            onRemove={(n) => void remove(n)}
            onMessage={(text) => show({ text })}
            onClose={onClose}
          />
        )}
      </AnimatePresence>
      {target && picked && (
        <HighlightPopover
          key={picked.key}
          item={picked}
          rect={target.rect}
          onColor={(color) => {
            setLastColor(color);
            void highlights.update(picked.ids, { color }).catch(() => show({ text: "Couldn’t change the colour" }));
          }}
          onNote={(text) => void setNote(picked, text)}
          onShare={() => share(picked)}
          onRemove={() => void remove(picked)}
          onClose={() => onTargetChange(null)}
        />
      )}
      <ShareCardModal content={card} onClose={() => setCard(null)} />
      <NoticeToast notice={notice} onHide={hide} />
    </>
  );
}
