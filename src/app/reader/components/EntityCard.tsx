"use client";

/**
 * "Who is this?": a card beside the clicked word. Known entries come from the wiki at the reader's
 * position, with no AI call. A name the wiki doesn't have is looked up in what was read so far, and
 * can be added.
 */

import * as React from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "motion/react";
import { ChevronRight, X } from "@/components/icons";
import type { EntitySnapshot, Frontier, WikiEntryType } from "@shared/knowledge/types";
import { applyLexiconText } from "@shared/pipeline/lexicon";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { useLexicon } from "@/lib/book/lexicon";
import { knowledge } from "@/lib/knowledge/bridge";
import { useEntity, useEntityLookup } from "@/lib/knowledge/useKnowledge";
import { useDismiss } from "@/components/assistant/useDismiss";
import { navigate } from "@/lib/shell/nav";
import { isListening } from "@/lib/shell/player";
import { leaveReader, readerShown } from "@/lib/shell/reader-session";

const TYPE_LABEL: Record<WikiEntryType, string> = {
  character: "Character",
  item: "Item",
  location: "Place",
  event: "Event",
  concept: "Concept",
};

export interface EntityCardProps {
  filePath: string;
  /** Known wiki entry. Omit (null) and pass `name` for the "not in the wiki" lookup. */
  entityId: string | null;
  /** Name for unknown-entity lookup (selection "Who's this?"). */
  name?: string;
  /** Default: the book's frontier. */
  frontier?: Frontier | null;
  /** Viewport rect of the clicked word / selection. */
  anchorRect: { top: number; left: number; bottom: number; right: number; width?: number; height?: number } | DOMRect;
  /** Label for a 0-based chapter index (default "Chapter <n+1>"). */
  chapterLabel?: (chapterIndex: number) => string;
  onAsk?: (entity: { id: string | null; name: string }) => void;
  onSimulate?: (entity: { id: string; name: string }) => void;
  /** Characters only: a short timeline up to the reader's position. */
  onStory?: (entity: { id: string; name: string }) => void;
  /** Default: leaves the book and opens the wiki page at this entry. */
  onOpenWiki?: (entityId: string) => void;
  /** Open another entity from the list of who they are close to. */
  onOpenEntity?: (entityId: string) => void;
  onClose: () => void;
}

const CARD_W = 320; // w-80
const GAP = 8;

function usePlacement(anchor: EntityCardProps["anchorRect"], ref: React.RefObject<HTMLDivElement | null>) {
  const [pos, setPos] = React.useState<{ top: number; left: number; above: boolean } | null>(null);
  React.useLayoutEffect(() => {
    const place = () => {
      const h = ref.current?.offsetHeight ?? 220;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const center = (anchor.left + anchor.right) / 2;
      const left = Math.min(Math.max(12, center - CARD_W / 2), vw - CARD_W - 12);
      const below = anchor.bottom + GAP;
      const above = below + h > vh - 12 && anchor.top - GAP - h > 12;
      setPos({ top: above ? anchor.top - GAP - h : Math.min(below, vh - h - 12), left, above });
    };
    place();
    const ro = typeof ResizeObserver !== "undefined" && ref.current ? new ResizeObserver(place) : null;
    if (ro && ref.current) ro.observe(ref.current);
    window.addEventListener("resize", place);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [anchor.top, anchor.left, anchor.bottom, anchor.right, ref]);
  return pos;
}

export function EntityCard({
  filePath, entityId, name, frontier, anchorRect, chapterLabel, onAsk, onSimulate, onStory, onOpenWiki, onOpenEntity, onClose,
}: EntityCardProps) {
  const reduce = useReducedMotion();
  const ref = React.useRef<HTMLDivElement>(null);
  const pos = usePlacement(anchorRect, ref);
  const lex = useLexicon();
  const t = React.useCallback((s: string) => applyLexiconText(s, lex, "display"), [lex]);
  const label = chapterLabel ?? ((i: number) => `Chapter ${i + 1}`);
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setMounted(true), []);

  const { data: entity, loading } = useEntity(filePath, entityId, frontier);
  const lookup = useEntityLookup(entityId ? null : filePath);
  const lookupName = name?.trim() ?? "";
  React.useEffect(() => {
    if (!entityId && lookupName) void lookup.lookup(lookupName, frontier ?? undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entityId, lookupName, frontier?.chapterIndex, frontier?.paraId, frontier?.mode]);

  useDismiss(ref, onClose);

  const openWiki = (id: string) => {
    if (onOpenWiki) return onOpenWiki(id);
    // The book steps aside; if it is reading aloud, it goes on behind the wiki.
    if (readerShown()) leaveReader(isListening());
    navigate({ view: "wiki", book: filePath, entryId: id });
  };

  const [added, setAdded] = React.useState<string | null>(null);
  const addToWiki = async () => {
    const r = lookup.result;
    if (!r) return;
    const first = r.refChapters.length ? Math.min(...r.refChapters) : Math.max(0, frontier?.chapterIndex ?? 0);
    const res = await knowledge.applyEdits(filePath, [
      { op: "create", entry: { name: r.name, type: r.type, shortDescription: r.description, firstAppearance: first } },
    ]);
    if (res.applied) setAdded(r.name);
  };

  if (!mounted) return null;

  const who = entity?.name ?? lookupName;
  return createPortal(
    <motion.div
      ref={ref}
      role="dialog"
      aria-label={who || "Who is this?"}
      className="glass-menu fixed z-[90] max-h-[min(32rem,80vh)] w-80 overflow-y-auto rounded-xl p-4 text-label"
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999 }}
      initial={{ opacity: 0, y: reduce ? 0 : pos?.above ? 4 : -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0 : 0.15 }}
    >
      {!entityId ? <UnknownEntity name={lookupName} state={lookup} t={t} label={label} added={added} />
        : entity ? <KnownEntity entity={entity} t={t} label={label} onOpenEntity={onOpenEntity} />
        : loading ? <CardSkeleton />
        : <p className="pr-7 text-sm text-label-secondary">Nothing about this has come up yet.</p>}

      {(entity || (onAsk && lookupName)) && (
        <div className="mt-3 border-t border-separator pt-1.5">
          {onAsk && <Action onClick={() => onAsk({ id: entity?.id ?? null, name: who })}>Ask about {t(who)}</Action>}
          {entity && onStory && entity.type === "character" && <Action onClick={() => onStory({ id: entity.id, name: entity.name })}>Their story so far</Action>}
          {entity && onSimulate && entity.type === "character" && <Action onClick={() => onSimulate({ id: entity.id, name: entity.name })}>What if they did something else</Action>}
          {entity && <Action onClick={() => openWiki(entity.id)}>Open in the story wiki</Action>}
          {!entityId && lookup.result && lookup.result.confidence > 0 && !added && <Action onClick={() => void addToWiki()}>Add to the story wiki</Action>}
        </div>
      )}

      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="focus-ring absolute top-3 right-3 grid size-7 place-items-center rounded-md text-label-secondary transition-colors duration-150 hover:bg-fill-tertiary hover:text-label"
      >
        <X className="size-4" />
      </button>
    </motion.div>,
    document.body,
  );
}

function Action({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="focus-ring -mx-2 flex min-h-8.5 w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 text-left text-sm font-medium text-label transition-colors duration-150 hover:bg-fill-tertiary">
      <span className="min-w-0 flex-1 truncate">{children}</span>
      <ChevronRight className="size-3.5 shrink-0 text-label-secondary" />
    </button>
  );
}

function KnownEntity({
  entity, t, label, onOpenEntity,
}: { entity: EntitySnapshot; t: (s: string) => string; label: (i: number) => string; onOpenEntity?: (id: string) => void }) {
  const status = entity.status && entity.status !== "active" ? entity.status.toLowerCase() : null;
  const gone = status === "deceased" || status === "dead" || status === "destroyed";
  const weight = entity.type !== "character" ? null : entity.significance >= 4 ? "main character" : entity.significance >= 3 ? "major character" : null;
  const kind = weight ? weight[0].toUpperCase() + weight.slice(1) : TYPE_LABEL[entity.type] ?? entity.type;
  return (
    <>
      <h3 className="text-title pr-7 break-words">{t(entity.name)}</h3>
      <p className="mt-0.5 text-sm text-label-secondary">
        {kind}{status && <>, <span className={gone ? "text-danger" : undefined}>{status}</span></>}
      </p>
      {entity.aliases.length > 0 && <p className="mt-0.5 text-xs text-label-secondary">Also called {entity.aliases.slice(0, 3).map(t).join(", ")}</p>}
      <p className="mt-2.5 text-sm text-label">{entity.shortDescription ? t(entity.shortDescription) : "No description yet."}</p>
      {entity.relationships.length > 0 && (
        <ul className="mt-2.5 space-y-0.5 text-sm">
          {entity.relationships.slice(0, 3).map((r) => (
            <li key={`${r.targetId}:${r.relation}`} className="flex gap-1.5">
              <button type="button" disabled={!onOpenEntity} onClick={() => onOpenEntity?.(r.targetId)} className="focus-ring max-w-[60%] truncate rounded-xs font-semibold text-label enabled:hover:text-brand">{t(r.targetName)}</button>
              <span className="min-w-0 truncate text-label-secondary">{r.relation}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-2.5 text-xs text-label-secondary">
        First seen in {label(entity.firstAppearance)}
        {entity.lastSeen !== entity.firstAppearance && <>, last in {label(entity.lastSeen)}</>}
      </p>
    </>
  );
}

function UnknownEntity({
  name, state, t, label, added,
}: {
  name: string;
  state: ReturnType<typeof useEntityLookup>;
  t: (s: string) => string;
  label: (i: number) => string;
  added: string | null;
}) {
  const { result } = state;
  const found = !!result && result.confidence > 0;
  return (
    <>
      <h3 className="text-title pr-7 break-words">{t(result?.name ?? name)}</h3>
      <p className="mt-0.5 text-sm text-label-secondary">{found && `${TYPE_LABEL[result.type]}, `}{found ? "not" : "Not"} in the story wiki yet</p>
      {state.loading && <p className="mt-2.5 text-sm"><ShimmerText>Looking through what you’ve read</ShimmerText></p>}
      {state.error && <p role="alert" className="mt-2.5 text-sm text-danger">{state.error.message}</p>}
      {result && (
        <>
          <p className="mt-2.5 text-sm text-label">{t(result.description)}</p>
          {result.refChapters.length > 0 && (
            <p className="mt-2 text-xs text-label-secondary">Mentioned in {[...new Set(result.refChapters)].sort((a, b) => a - b).map(label).join(", ")}</p>
          )}
        </>
      )}
      {added && <p role="status" className="mt-2 text-sm text-success">{t(added)} is in the story wiki now.</p>}
    </>
  );
}

function CardSkeleton() {
  return (
    <div aria-busy aria-label="Loading" className="space-y-2.5 pr-7">
      <div className="h-5 w-1/2 rounded-xs bg-fill-tertiary" />
      <div className="h-3 w-full rounded-xs bg-fill-tertiary" />
      <div className="h-3 w-4/5 rounded-xs bg-fill-tertiary" />
    </div>
  );
}
