"use client";

/** People, places and things from the wikis of the books being read, by name. Never ahead of the reader (main holds those back). */

import * as React from "react";
import { fold } from "@shared/library/palette";
import type { EntityIndexItem } from "@shared/knowledge/types";
import { hasRpc } from "@/lib/ai/rpc";
import { knowledge } from "@/lib/knowledge/bridge";
import type { MockItem } from "@/lib/mock-data";

export interface WikiMatch {
  item: MockItem;
  id: string;
  name: string;
  about: string;
}

const MAX = 8;

const matches = (e: EntityIndexItem, q: string) => [e.name, ...e.aliases].some((n) => ` ${fold(n)}`.includes(` ${q}`));

export function useWikiMatches(query: string, books: readonly MockItem[]): WikiMatch[] {
  const [found, setFound] = React.useState<{ query: string; list: WikiMatch[] }>({ query: "", list: [] });
  const q = fold(query.trim());
  React.useEffect(() => {
    if (q.length < 2 || !hasRpc()) return;
    let alive = true;
    const t = setTimeout(async () => {
      const perBook = await Promise.all(books.map(async (item) => {
        const index = await knowledge.entityIndex(item.filePath).catch(() => [] as EntityIndexItem[]);
        return index.filter((e) => matches(e, q)).map((e) => ({ item, e }));
      }));
      const list = await Promise.all(perBook.flat().slice(0, MAX).map(async ({ item, e }) => {
        const full = await knowledge.entity(item.filePath, e.id).catch(() => null);
        return { item, id: e.id, name: e.name, about: full?.shortDescription ?? "" };
      }));
      if (alive) setFound({ query: q, list });
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, books]);
  return found.query === q ? found.list : [];
}
