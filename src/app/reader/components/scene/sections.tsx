"use client";

/**
 * What the visible page shows, block by block: the people, then where and when, then the rest. To add
 * one, give `SceneModel` a field and a block here.
 */

import * as React from "react";
import { relationText } from "@shared/knowledge/relation-text";
import { GitBranch, History, MapPin, Sun, Users } from "@/components/icons";
import type { WikiEntryType } from "@shared/knowledge/types";
import type { SceneModel, SceneMood } from "@shared/scene/types";
import { cn } from "@/lib/utils";

export interface SceneActions {
  chapterLabel: (chapterIndex: number) => string;
  onOpenEntity: (id: string, rect: DOMRect) => void;
  /** A name the wiki doesn't know: look it up. */
  onLookupName: (name: string, rect: DOMRect) => void;
  /** Mark where this entity is named on the page (null clears). */
  onFocusEntity: (id: string | null) => void;
}

const TIME_WORD = { skip: "", flashback: "Back then: ", meanwhile: "Elsewhere: ", when: "" } as const;
const THING_LABEL: Record<WikiEntryType, string> = {
  character: "Character", item: "Item", location: "Place", event: "Event", concept: "Idea",
};
const MOOD_TEXT: Record<SceneMood, string> = {
  battle: "A fight is on", dread: "Something feels wrong", sorrow: "A sad moment", warmth: "A warm moment", wonder: "A moment of wonder",
};

const rowClass = "-mx-2 block w-[calc(100%+1rem)] rounded-md px-2 py-1 text-left";

/** A row that opens the entity's card and marks its name on the page while pointed at. */
function EntityRow({ id, actions, children }: { id: string; actions: SceneActions; children: React.ReactNode }) {
  return (
    <button
      type="button"
      className={cn(rowClass, "focus-ring transition-colors duration-150 hover:bg-fill-tertiary")}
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

function Person({ name, tag, live, children }: { name: string; tag?: string | null; live?: boolean; children?: React.ReactNode }) {
  return (
    <>
      <span className="flex items-baseline gap-3">
        <span className="min-w-0 flex-1 truncate text-base font-bold text-label">{name}</span>
        {tag && <span className={cn("shrink-0 text-xs font-semibold", live ? "text-brand" : "text-label-secondary")}>{tag}</span>}
      </span>
      {children && <span className="line-clamp-3 text-sm text-label-secondary">{children}</span>}
    </>
  );
}

/** One fact about the page: an icon and a line. */
function Fact({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span className="flex gap-2.5 text-sm text-label-secondary">
      <span aria-hidden className="mt-px shrink-0 [&_svg]:size-4.5">{icon}</span>
      <span className="min-w-0 flex-1">{children}</span>
    </span>
  );
}

function Block({ title, children }: { title?: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-separator py-4 first:border-t-0">
      {title && <h3 className="mb-2 text-base font-bold text-label">{title}</h3>}
      {children}
    </section>
  );
}

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const sceneIsEmpty = (s: SceneModel) =>
  !s.previously && !s.time && !s.place && !s.stats && !s.mood && s.cast.length + s.newcomers.length + s.ties.length + s.things.length + s.threads.length + s.unknownNames.length === 0;

export function SceneSections({ scene: s, actions }: { scene: SceneModel; actions: SceneActions }) {
  // Listed as new, a person isn't listed again among those already known.
  const known = s.cast.filter((c) => !s.newcomers.some((n) => n.id === c.id));
  const people = known.length + s.newcomers.length > 0;
  const facts = !!(s.place || s.time || s.ties.length || s.mood);
  return (
    <>
      {s.previously && (
        <Block title="In the last chapter">
          <p className="text-sm text-label-secondary">{s.previously}</p>
        </Block>
      )}

      {(people || facts) && (
        <Block>
          {people && (
            <ul className="space-y-1.5">
              {known.map((c) => (
                <li key={c.id}>
                  <EntityRow id={c.id} actions={actions}>
                    <Person name={c.name} tag={c.active ? "In this line" : c.speaks ? "Speaks" : null} live={c.active}>
                      {c.awayFor !== null && `Back after ${c.awayFor} chapters, last seen in ${actions.chapterLabel(c.lastSeen)}. `}
                      {c.description}
                    </Person>
                  </EntityRow>
                </li>
              ))}
              {s.newcomers.map((n) => (
                <li key={n.id} className={rowClass}>
                  <Person name={n.name} tag={n.type === "character" ? "New" : `New ${THING_LABEL[n.type].toLowerCase()}`}>{n.fact || null}</Person>
                </li>
              ))}
            </ul>
          )}
          {facts && (
            <ul className={cn("space-y-1", people && "mt-3")}>
              {s.place && (
                <li>
                  {s.place.id === null ? <span className={rowClass}><Fact icon={<MapPin />}>{upper(s.place.name)}</Fact></span> : (
                    <EntityRow id={s.place.id} actions={actions}>
                      <Fact icon={<MapPin />}>
                        <span className="font-semibold text-label">{upper(s.place.name)}</span>
                        {!s.place.onPage && ", named earlier"}
                        {s.place.description && <span className="line-clamp-3">{s.place.description}</span>}
                      </Fact>
                    </EntityRow>
                  )}
                </li>
              )}
              {s.time && <li className={rowClass}><Fact icon={<History />}>{upper(`${TIME_WORD[s.time.kind]}${s.time.text}`)}</Fact></li>}
              {s.ties.map((t) => (
                <li key={`${t.sourceId}:${t.targetId}:${t.relation}`} className={rowClass}>
                  <Fact icon={<Users />}><span className="font-semibold text-label">{t.sourceName}</span> and <span className="font-semibold text-label">{t.targetName}</span>: {relationText(t.relation)}</Fact>
                </li>
              ))}
              {s.mood && <li className={rowClass}><Fact icon={<Sun />}>{MOOD_TEXT[s.mood]}</Fact></li>}
            </ul>
          )}
        </Block>
      )}

      {s.stats && (
        <Block title={s.stats.source === "page" ? "Stats" : "Last known stats"}>
          <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1.5 text-sm">
            {s.stats.rows.map((r) => (
              <React.Fragment key={r.name}>
                <dt className="truncate text-label-secondary">{r.name}</dt>
                <dd className="text-right font-semibold text-label tabular-nums">
                  {r.previous && <><span className="font-medium text-label-secondary line-through">{r.previous}</span><span className="sr-only"> is now</span>{" "}</>}
                  {r.value}
                </dd>
              </React.Fragment>
            ))}
          </dl>
        </Block>
      )}

      {s.things.length > 0 && (
        <Block title="Worth remembering">
          <ul className="space-y-1.5">
            {s.things.map((x) => (
              <li key={x.id}>
                <EntityRow id={x.id} actions={actions}><Person name={x.name} tag={THING_LABEL[x.type]}>{x.description}</Person></EntityRow>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {s.threads.length > 0 && (
        <Block title="Still open">
          <ul className="space-y-3">
            {s.threads.map((a) => (
              <li key={a.id} className="flex gap-2.5">
                <GitBranch aria-hidden className="mt-px size-4.5 shrink-0 text-label-secondary" />
                <p className="min-w-0 text-sm text-label-secondary">
                  <span className="block font-semibold text-label">{a.name}</span>
                  {a.latestBeat || a.description}
                </p>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {s.unknownNames.length > 0 && (
        <Block title={s.hasWiki ? "Not in the wiki yet" : "Names on this page"}>
          <ul className="flex flex-wrap gap-1.5">
            {s.unknownNames.map((n) => (
              <li key={n} className="max-w-full">
                <button
                  type="button"
                  aria-label={`Look up ${n}`}
                  onClick={(e) => actions.onLookupName(n, e.currentTarget.getBoundingClientRect())}
                  className="focus-ring h-8 max-w-full truncate rounded-full bg-fill-secondary px-3 text-xs font-medium text-label transition-colors duration-150 hover:bg-fill"
                >
                  {n}
                </button>
              </li>
            ))}
          </ul>
        </Block>
      )}
    </>
  );
}
