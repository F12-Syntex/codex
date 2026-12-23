"use client";

/**
 * Scene sections — one block per kind of thing a page can show. The margin cards and the Scene
 * panel render the same list, so a section is written (and restyled) once. To add one, give
 * `SceneModel` a field and append an entry here; order is priority, since margin cards that don't
 * fit are dropped from the end.
 */

import * as React from "react";
import type { WikiEntryType } from "@shared/knowledge/types";
import type { SceneModel } from "@shared/scene/types";
import { cn } from "@/lib/utils";
import { entityColor } from "../EntityCard";

export interface SceneActions {
  chapterLabel: (chapterIndex: number) => string;
  onOpenEntity: (id: string, rect: DOMRect) => void;
  /** A name the wiki doesn't know: look it up. */
  onLookupName: (name: string, rect: DOMRect) => void;
  /** Mark where this entity is named on the page (null clears). */
  onFocusEntity: (id: string | null) => void;
}

export interface SceneSection {
  id: string;
  title: string;
  node: React.ReactNode;
}

const TIME_TITLE = { skip: "Time passes", flashback: "Back then", meanwhile: "Elsewhere", when: "When" } as const;

const THING_LABEL: Record<WikiEntryType, string> = {
  character: "Character", item: "Item", location: "Place", event: "Event", concept: "Concept",
};

const rowClass =
  "focus-ring pressable -mx-2 flex w-[calc(100%+1rem)] items-start gap-2.5 rounded-md px-2 py-1.5 text-left transition-colors duration-150 hover:bg-fill-tertiary";

export function Initial({ name, color, active = false, className }: { name: string; color: string; active?: boolean; className?: string }) {
  const c = entityColor(color);
  return (
    <span
      aria-hidden
      className={cn("grid size-6 shrink-0 place-items-center rounded-full font-display text-xs font-semibold transition-shadow duration-300", className)}
      style={{
        color: `color-mix(in srgb, ${c} 75%, var(--label))`,
        backgroundColor: `color-mix(in srgb, ${c} 22%, var(--bg-surface))`,
        ...(active ? { boxShadow: `0 0 0 2px ${c}` } : {}),
      }}
    >
      {Array.from(name.replace(/^the\s+/i, ""))[0]?.toUpperCase()}
    </span>
  );
}

function EntityRow({ id, actions, children }: { id: string; actions: SceneActions; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className={rowClass}
      onClick={(e) => actions.onOpenEntity(id, e.currentTarget.getBoundingClientRect())}
      onMouseEnter={() => actions.onFocusEntity(id)}
      onMouseLeave={() => actions.onFocusEntity(null)}
      onFocus={() => actions.onFocusEntity(id)}
      onBlur={() => actions.onFocusEntity(null)}
    >
      {children}
    </button>
  );
}

export function sceneSections(s: SceneModel, actions: SceneActions, opts: { compact: boolean }): SceneSection[] {
  const { compact } = opts;
  const clamp = compact ? "line-clamp-2" : "line-clamp-4";
  const out: SceneSection[] = [];

  if (s.previously) {
    out.push({
      id: "previously",
      title: "Previously",
      node: <p className={cn("text-sm leading-relaxed text-label-secondary", compact ? "line-clamp-6" : "")}>{s.previously}</p>,
    });
  }

  if (s.time) {
    out.push({
      id: "time",
      title: TIME_TITLE[s.time.kind],
      node: <p className="font-display text-base text-label first-letter:uppercase">{s.time.text}</p>,
    });
  }

  if (s.place) {
    const p = s.place;
    out.push({
      id: "place",
      title: p.onPage ? "Place" : "Last place named",
      node: p.id === null ? (
        <p className="font-display text-base font-semibold text-label first-letter:uppercase">{p.name}</p>
      ) : (
        <EntityRow id={p.id} actions={actions}>
          <span className="min-w-0">
            <span className="block truncate font-display text-base font-semibold text-label">{p.name}</span>
            {p.description && <span className={cn("mt-0.5 text-xs leading-relaxed text-label-secondary", clamp)}>{p.description}</span>}
          </span>
        </EntityRow>
      ),
    });
  }

  if (s.stats) {
    const { rows, source } = s.stats;
    out.push({
      id: "stats",
      title: source === "page" ? "Stats" : "Last known stats",
      node: (
        <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1.5 text-sm">
          {rows.slice(0, compact ? 6 : rows.length).map((r) => (
            <React.Fragment key={r.name}>
              <dt className="truncate text-label-secondary">{r.name}</dt>
              <dd className="text-right font-medium tabular-nums text-label">
                {r.previous && (
                  <>
                    <span className="font-normal text-label-secondary line-through">{r.previous}</span>
                    <span className="sr-only"> is now</span>{" "}
                  </>
                )}
                {r.value}
              </dd>
            </React.Fragment>
          ))}
        </dl>
      ),
    });
  }

  if (s.cast.length > 0) {
    out.push({
      id: "cast",
      title: "On this page",
      node: (
        <ul>
          {s.cast.slice(0, compact ? 4 : s.cast.length).map((c) => (
            <li key={c.id}>
              <EntityRow id={c.id} actions={actions}>
                <Initial name={c.name} color={c.color} active={c.active} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-headline leading-6">{c.name}</span>
                  {c.awayFor !== null ? (
                    <span className="block text-xs text-label-secondary">
                      Back after {c.awayFor} chapters, last seen {actions.chapterLabel(c.lastSeen)}
                    </span>
                  ) : null}
                  {c.description && (!compact || c.awayFor === null) && (
                    <span className={cn("text-xs leading-relaxed text-label-secondary", clamp)}>{c.description}</span>
                  )}
                </span>
              </EntityRow>
            </li>
          ))}
        </ul>
      ),
    });
  }

  if (s.newcomers.length > 0) {
    out.push({
      id: "newcomers",
      title: "New in this chapter",
      node: (
        <ul className="space-y-2">
          {s.newcomers.slice(0, compact ? 2 : s.newcomers.length).map((n) => (
            <li key={n.id} className="flex items-start gap-2.5">
              <Initial name={n.name} color={n.color} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-headline leading-6 text-label">
                  {n.name} {n.type !== "character" && <span className="text-xs font-normal text-label-secondary">{THING_LABEL[n.type]}</span>}
                </span>
                {n.fact && <span className={cn("text-xs leading-relaxed text-label-secondary", clamp)}>{n.fact}</span>}
              </span>
            </li>
          ))}
        </ul>
      ),
    });
  }

  if (s.ties.length > 0) {
    out.push({
      id: "ties",
      title: "Between them",
      node: (
        <ul className="space-y-1.5 text-sm">
          {s.ties.slice(0, compact ? 3 : s.ties.length).map((t) => (
            <li key={`${t.sourceId}:${t.targetId}:${t.relation}`} className="leading-snug">
              <span className="font-medium text-label">{t.sourceName}</span>
              <span className="text-label-secondary"> and </span>
              <span className="font-medium text-label">{t.targetName}</span>
              <span className="block text-xs text-label-secondary first-letter:uppercase">{t.relation}</span>
            </li>
          ))}
        </ul>
      ),
    });
  }

  if (s.things.length > 0) {
    out.push({
      id: "things",
      title: "Worth remembering",
      node: (
        <ul>
          {s.things.slice(0, compact ? 2 : s.things.length).map((x) => (
            <li key={x.id}>
              <EntityRow id={x.id} actions={actions}>
                <span className="min-w-0">
                  <span className="block truncate text-headline">
                    {x.name} <span className="text-xs font-normal text-label-secondary">{THING_LABEL[x.type]}</span>
                  </span>
                  {x.description && <span className={cn("mt-0.5 text-xs leading-relaxed text-label-secondary", clamp)}>{x.description}</span>}
                </span>
              </EntityRow>
            </li>
          ))}
        </ul>
      ),
    });
  }

  if (s.threads.length > 0) {
    out.push({
      id: "threads",
      title: "Story threads",
      node: (
        <ul className="space-y-2">
          {s.threads.slice(0, compact ? 1 : s.threads.length).map((a) => (
            <li key={a.id}>
              <p className="text-headline text-label">{a.name}</p>
              {(a.latestBeat || a.description) && (
                <p className={cn("mt-0.5 text-xs leading-relaxed text-label-secondary", clamp)}>{a.latestBeat || a.description}</p>
              )}
            </li>
          ))}
        </ul>
      ),
    });
  }

  if (s.unknownNames.length > 0) {
    out.push({
      id: "names",
      title: s.hasWiki ? "Not in the wiki yet" : "Names on this page",
      node: (
        <div className="flex flex-wrap gap-1.5">
          {s.unknownNames.map((n) => (
            <button
              key={n}
              type="button"
              title={`Who or what is ${n}?`}
              onClick={(e) => actions.onLookupName(n, e.currentTarget.getBoundingClientRect())}
              className="focus-ring pressable inline-flex h-7 max-w-full items-center truncate rounded-full bg-fill-tertiary px-3 text-xs font-medium text-label transition-colors duration-150 hover:bg-fill-secondary"
            >
              {n}
            </button>
          ))}
        </div>
      ),
    });
  }

  return out;
}
