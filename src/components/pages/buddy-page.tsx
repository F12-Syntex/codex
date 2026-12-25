"use client";

/** Buddy: talk about a book, as far as you have read it. */

import * as React from "react";
import { BuddyBook } from "@/app/buddy/components/buddy-book";
import { ChooseBook } from "@/components/pages/choose-book";
import { hasRpc } from "@/lib/ai/rpc";
import { assistant } from "@/lib/assistant/bridge";
import type { MockItem } from "@/lib/mock-data";
import { navigate } from "@/lib/shell/nav";

/** The conversation to open: the one asked for, else the latest about this book. Undefined until known. */
function useFirstThread(filePath: string | undefined, wanted: string | undefined): string | null | undefined {
  const [latest, setLatest] = React.useState<string | null | undefined>(undefined);
  React.useEffect(() => {
    if (!filePath || wanted || !hasRpc()) return;
    let alive = true;
    assistant.threads(filePath).then((list) => alive && setLatest(list[0]?.id ?? null), () => alive && setLatest(null));
    return () => { alive = false; };
  }, [filePath, wanted]);
  return wanted ?? latest;
}

export function BuddyPage({ item, threadId }: { item: MockItem | null; threadId?: string }) {
  const first = useFirstThread(item?.filePath, threadId);
  if (!item) {
    return <ChooseBook title="Buddy" note="Ask anything about a book. Buddy knows the story as far as you have read, and nothing after it." onPick={(b) => navigate({ view: "buddy", book: b.filePath }, { replace: true })} />;
  }
  // The conversation is chosen before the page opens, so it never flickers from one to another.
  return first === undefined ? null : <BuddyBook key={threadId ?? "latest"} item={item} threadId={first} />;
}
