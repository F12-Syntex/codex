"use client";

/** Story wiki: everyone and everything in a book, as far as it has been read. */

import { WikiBook } from "@/app/wiki/components/wiki-book";
import { WikiProvider } from "@/app/wiki/components/wiki-context";
import { ChooseBook } from "@/components/pages/choose-book";
import type { MockItem } from "@/lib/mock-data";
import { navigate } from "@/lib/shell/nav";

export function WikiPage({ item, entryId, tab }: { item: MockItem | null; entryId?: string; tab?: string }) {
  if (!item) {
    return <ChooseBook title="Story wiki" note="Characters, places and events of a book, kept as you read and never ahead of you." onPick={(b) => navigate({ view: "wiki", book: b.filePath }, { replace: true })} />;
  }
  return (
    <WikiProvider item={item}>
      <WikiBook entryId={entryId} section={tab === "graph" || tab === "hero" ? tab : "story"} />
    </WikiProvider>
  );
}
