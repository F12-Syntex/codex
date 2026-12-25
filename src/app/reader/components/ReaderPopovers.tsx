"use client";

/** What opens at a word of the page: a character's card and menu, Define, and the recap sheets. */

import type { EntityIndexItem, WikiEntryType } from "@shared/knowledge/types";
import type { Lexicon } from "@shared/pipeline/types";
import { applyLexiconText } from "@shared/pipeline/lexicon";
import { DefinePopover } from "@/components/assistant";
import type { CompanionView } from "@/components/companion/ReaderCompanions";
import { openAssistant } from "@/lib/assistant/open";
import type { SelectionPayload } from "@/lib/assistant/selection";
import { EntityCard } from "./EntityCard";
import { EntityContextMenu } from "./EntityContextMenu";
import { RecapSheet } from "./RecapSheet";

export type Rect = { top: number; left: number; bottom: number; right: number; width: number; height: number };
export const rectOf = (r: { x: number; y: number; width: number; height: number }): Rect => ({
  top: r.y, left: r.x, bottom: r.y + r.height, right: r.x + r.width, width: r.width, height: r.height,
});

export interface EntityCardState {
  entityId: string | null;
  name?: string;
  rect: Rect | DOMRect;
  /** Paragraph the entity was clicked in (branch point for "Simulate"). */
  paraIndex?: number;
}

export interface EntityMenuState { entity: EntityIndexItem; x: number; y: number; paraIndex: number }

interface ReaderPopoversProps {
  filePath: string;
  title: string;
  lexicon: Lexicon;
  chapterLabel: (index: number) => string;
  card: EntityCardState | null;
  onCardChange: (c: EntityCardState | null) => void;
  menu: EntityMenuState | null;
  onMenuChange: (m: EntityMenuState | null) => void;
  define: SelectionPayload | null;
  onDefineChange: (d: SelectionPayload | null) => void;
  findEntityByName: (name: string) => string | null;
  onSimulate: (entity: { id: string; name: string }, paraIndex?: number) => void;
  onCompanion: (view: CompanionView) => void;
  onOpenWiki: (entryId?: string) => void;
  /** "Previously on" when the book is opened after a while. */
  recapOnReopen: boolean;
  /** The recap asked for from Listen; each opening is a new sheet. */
  spokenRecap: { id: number; open: boolean };
  onSpokenRecapClose: () => void;
  speech: { voice: string; rate: number; pitch: number; volume: number };
  onListen: () => void;
}

export function ReaderPopovers({
  filePath, title, lexicon, chapterLabel, card, onCardChange, menu, onMenuChange, define, onDefineChange, findEntityByName,
  onSimulate, onCompanion, onOpenWiki, recapOnReopen, spokenRecap, onSpokenRecapClose, speech, onListen,
}: ReaderPopoversProps) {
  const openEntity = (id: string, rect: DOMRect) => onCardChange({ entityId: id, rect });
  return (
    <>
      {card && (
        <EntityCard
          filePath={filePath}
          entityId={card.entityId}
          name={card.name}
          anchorRect={card.rect}
          chapterLabel={chapterLabel}
          onAsk={(e) => {
            onCardChange(null);
            if (e.id) openAssistant({ entityId: e.id }, { filePath });
            else openAssistant(undefined, { filePath, mode: "lookup", prompt: `Who is ${e.name}?`, autoSend: true });
          }}
          onSimulate={(e) => {
            onCardChange(null);
            onSimulate(e, card.paraIndex);
          }}
          onStory={(entity) => {
            onCardChange(null);
            onCompanion({ kind: "story", entity });
          }}
          onOpenWiki={(id) => onOpenWiki(id)}
          onOpenEntity={(id) => onCardChange({ ...card, entityId: id, name: undefined })}
          onClose={() => onCardChange(null)}
        />
      )}

      {menu && (
        <EntityContextMenu
          entity={{ id: menu.entity.id, name: applyLexiconText(menu.entity.name, lexicon, "display"), type: menu.entity.type as WikiEntryType, color: menu.entity.color }}
          x={menu.x}
          y={menu.y}
          onSimulate={() => onSimulate({ id: menu.entity.id, name: menu.entity.name }, menu.paraIndex)}
          onOpenWiki={() => onOpenWiki(menu.entity.id)}
          onAsk={() => openAssistant({ entityId: menu.entity.id }, { filePath })}
          onClose={() => onMenuChange(null)}
        />
      )}

      {define && <Define filePath={filePath} title={title} selection={define} onClose={() => onDefineChange(null)} onWhoIs={(name) => {
        onDefineChange(null);
        onCardChange({ entityId: findEntityByName(name), name, rect: rectOf(define.rect) });
      }} />}

      {recapOnReopen && <RecapSheet filePath={filePath} chapterLabel={chapterLabel} bookTitle={title} onEntityClick={openEntity} speech={speech} onListen={onListen} />}
      {spokenRecap.id > 0 && (
        <RecapSheet key={spokenRecap.id} filePath={filePath} chapterLabel={chapterLabel} bookTitle={title} open={spokenRecap.open} onClose={onSpokenRecapClose} onEntityClick={openEntity} speech={speech} listen />
      )}
    </>
  );
}

function Define({ filePath, title, selection: { text, sentence, rect, ref: para }, onClose, onWhoIs }: {
  filePath: string;
  title: string;
  selection: SelectionPayload;
  onClose: () => void;
  onWhoIs: (name: string) => void;
}) {
  return <DefinePopover term={text} sentence={sentence} anchorRect={rect} filePath={filePath} bookTitle={title} ref={para} onClose={onClose} onWhoIs={onWhoIs} />;
}
