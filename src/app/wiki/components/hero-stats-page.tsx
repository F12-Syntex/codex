"use client";

/** The protagonist's numbers: abilities, belongings and state, as the story keeps count of them. */

import type { WikiSnapshot } from "@shared/knowledge/types";
import { WIKI_STAT_CATEGORY_META, WIKI_STAT_CATEGORY_ORDER } from "@/lib/wiki-type-meta";
import { Button } from "@/components/ui/button";
import { Notice } from "./notice";
import { useWiki } from "./wiki-context";
import { WikiHero } from "./wiki-hero";

type Stat = NonNullable<WikiSnapshot["mc"]>["stats"][number];

function Rows({ stats, gone }: { stats: Stat[]; gone?: boolean }) {
  const { chapterNo } = useWiki();
  return (
    <ul className="[&>*+*]:border-t [&>*+*]:border-separator">
      {stats.map((s) => (
        <li key={`${s.category}:${s.name}`} className="flex min-h-12 items-center gap-4 py-1.5">
          <span className="min-w-0 flex-1">
            <span className={gone ? "block text-base text-label-secondary" : "block text-base text-label"}>{s.name}</span>
            <span className="block text-xs text-label-secondary">{gone ? "Gone since" : "As of"} chapter {chapterNo(s.chapter) ?? s.chapter + 1}</span>
          </span>
          {s.value && <span className="text-headline text-label tabular-nums">{s.value}</span>}
        </li>
      ))}
    </ul>
  );
}

export function HeroStatsPage() {
  const { snap, entries, heroId, openEntry } = useWiki();
  const hero = heroId ? entries.get(heroId) : undefined;
  const stats = snap?.mc?.stats ?? [];
  if (!hero || stats.length === 0) return <Notice title="Nothing counted yet">Levels, abilities and belongings appear here when the story mentions them.</Notice>;
  const active = stats.filter((s) => s.active);
  const gone = stats.filter((s) => !s.active);
  const categories = [...new Set([...WIKI_STAT_CATEGORY_ORDER, ...active.map((s) => s.category || "other")])];
  const label = (c: string) => WIKI_STAT_CATEGORY_META[c]?.label ?? c.charAt(0).toUpperCase() + c.slice(1);
  return (
    <>
      <WikiHero line="Main character" title={hero.name} actions={<Button variant="cover" onClick={() => openEntry(hero.id)}>Open {hero.name}</Button>}>
        <p>{hero.shortDescription}</p>
      </WikiHero>
      <div className="mt-7 grid gap-x-12 gap-y-8 @3xl:grid-cols-2">
        {categories.map((c) => {
          const mine = active.filter((s) => (s.category || "other") === c);
          return mine.length > 0 && <section key={c}><h2 className="text-title text-label">{label(c)}</h2><Rows stats={mine} /></section>;
        })}
        {gone.length > 0 && <section><h2 className="text-title text-label">Lost or used up</h2><Rows stats={gone} gone /></section>}
      </div>
    </>
  );
}
