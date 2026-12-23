"use client";

/** Everything `useBookNavigation` shows over the page: Find, Go to, notes, links, pictures, Back. */

import { AnimatePresence } from "motion/react";
import type { BookNavigation } from "../../hooks/useBookNavigation";
import { BackPill } from "./BackPill";
import { ExternalLinkDialog } from "./ExternalLinkDialog";
import { FindPanel } from "./FindPanel";
import { GoToDialog } from "./GoToDialog";
import { ImageViewer } from "./ImageViewer";
import { NotePopover } from "./NotePopover";

export function NavigationLayer({ nav, where, fontFamily }: { nav: BookNavigation; where: string; fontFamily: string }) {
  const { note, viewer } = nav;
  return (
    <>
      <style>{STYLES}</style>
      <AnimatePresence>
        {nav.findOpen && (
          <FindPanel key="find" find={nav.find} titleOf={nav.titleOf} focusKey={nav.findFocus} side={nav.findSide} onClose={nav.closeFind} />
        )}
      </AnimatePresence>
      <BackPill visible={nav.offerBack} onBack={nav.back} onDismiss={nav.dismissBack} />
      <GoToDialog open={nav.goToOpen} chapters={nav.goToChapters} where={where} onGo={nav.goTo} onClose={nav.closeGoTo} />
      {note && (
        <NotePopover
          key={`${note.rect.x}:${note.rect.y}:${note.label}`}
          note={note}
          fontFamily={fontFamily}
          onContentClick={(e) => {
            const el = (e.target as HTMLElement).closest<HTMLElement>("[data-link]");
            if (el) nav.followLink(note.chapter, el);
          }}
          onGoToNote={() => { if (note.link.kind === "note") nav.jumpToTarget(note.link.target); }}
          onClose={nav.closeNote}
        />
      )}
      <ExternalLinkDialog url={nav.externalUrl} onClose={nav.closeExternal} />
      {viewer && (
        <ImageViewer
          images={viewer.images}
          index={viewer.index}
          onIndexChange={(index) => nav.setViewer({ ...viewer, index })}
          onClose={() => nav.setViewer(null)}
        />
      )}
    </>
  );
}

const STYLES = `
  .book-link { cursor: pointer; border-radius: 0.2em; transition: background-color 0.15s ease; }
  .book-link:hover { background: color-mix(in srgb, var(--accent-brand) 14%, transparent); }
  .book-link[data-link-kind="ref"], .book-link[data-link-kind="external"], .book-link[data-link-kind="back"] {
    color: color-mix(in srgb, var(--accent-brand) 72%, currentColor);
    text-decoration: underline color-mix(in srgb, var(--accent-brand) 45%, transparent);
    text-underline-offset: 0.2em;
  }
  /* A note marker is one small character: give it something to aim at without moving the line. */
  .book-link[data-link-kind="note"] {
    color: color-mix(in srgb, var(--accent-brand) 80%, currentColor);
    font-weight: 600;
    position: relative;
  }
  .book-link[data-link-kind="note"]::after { content: ""; position: absolute; inset: -0.5em -0.45em; }
  .reader-content [data-para-id] img { cursor: zoom-in; }
  .reader-note ol, .reader-note ul { padding: 0; margin: 0; list-style: none; }
  ::highlight(codex-find) { background-color: color-mix(in srgb, var(--system-yellow) 38%, transparent); }
  ::highlight(codex-find-current) { background-color: color-mix(in srgb, var(--system-orange) 72%, transparent); }
  ::highlight(codex-landing) { background-color: color-mix(in srgb, var(--accent-brand) 22%, transparent); }
`;
