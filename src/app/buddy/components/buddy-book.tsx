"use client";

/** Buddy for one book: the conversation in the middle, the tools and earlier conversations beside it. */

import * as React from "react";
import { Plus } from "@/components/icons";
import { ConversationView, ThreadRows, useConversation } from "@/components/assistant";
import { SuggestionChip } from "@/components/assistant/QuickActions";
import { BookPicker } from "@/components/pages/book-picker";
import { useLibrary } from "@/components/shell/library-context";
import { SidePanel } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { onOpenAssistant, type OpenAssistantRequest } from "@/lib/assistant/open";
import type { MockItem } from "@/lib/mock-data";
import { navigate } from "@/lib/shell/nav";
import { QUICK_ACTIONS } from "@shared/assistant/quick-actions";
import { BuddyTools } from "./buddy-tools";
import { usePlace } from "./usePlace";

export function BuddyBook({ item, threadId }: {
  item: MockItem;
  /** The conversation to go on with; null starts a new one. */
  threadId: string | null;
}) {
  const { read } = useLibrary();
  const { filePath, title } = item;
  const [request, setRequest] = React.useState<OpenAssistantRequest | null>(null);
  React.useEffect(() => onOpenAssistant((req) => {
    if (!req.filePath || req.filePath === filePath) setRequest(req);
  }), [filePath]);
  const chat = useConversation({ filePath, threadId, request });
  const place = usePlace(filePath);
  const { focusComposer } = chat;
  React.useEffect(() => focusComposer(), [focusComposer]);

  // What has already been asked here isn't suggested again.
  const asked = new Set(chat.messages.flatMap((m) => m.role === "user" ? m.blocks.map((b) => ("text" in b ? b.text : "")) : []));
  const suggestions = QUICK_ACTIONS.filter((q) => !asked.has(q.prompt)).slice(0, 3)
    .map((q) => <SuggestionChip key={q.id} onClick={() => chat.quick(q)}>{q.label}</SuggestionChip>);

  return (
    <div className="flex h-full min-w-0">
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex shrink-0 items-center justify-between gap-6 border-b border-separator px-8 pt-6 pb-4">
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-bold tracking-tight text-label">Buddy</h1>
            <p className="truncate text-base text-label-secondary">{chat.thread?.title ?? "New conversation"}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {chat.messages.length > 0 && <Button variant="ghost" onClick={chat.startNew}><Plus />New</Button>}
            <BookPicker value={filePath} onPick={(b) => navigate({ view: "buddy", book: b.filePath }, { replace: true })} className="max-w-56" />
          </div>
        </header>
        <ConversationView
          chat={chat}
          size="page"
          bookTitle={title}
          {...(place.upTo ? { frontierLabel: place.upTo } : {})}
          suggestions={suggestions}
          onReveal={(ref) => read(item, { reveal: ref })}
          onOpenEntity={(entryId) => navigate({ view: "wiki", book: filePath, entryId })}
        />
      </section>
      <SidePanel label="Tools and conversations">
        <ScrollArea className="min-h-0 flex-1">
          <div className="px-3 pt-4 pb-5">
            <h2 className="px-2 pb-1.5 text-section">Tools</h2>
            <BuddyTools item={item} place={place} chat={chat} />
            <h2 className="px-2 pt-6 pb-1.5 text-section">Conversations</h2>
            <ThreadRows threads={chat.threads} activeId={chat.thread?.id ?? null} onSelect={chat.selectThread} onDelete={(id) => void chat.removeThread(id)} />
          </div>
        </ScrollArea>
      </SidePanel>
    </div>
  );
}
