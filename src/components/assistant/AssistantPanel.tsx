"use client";

/**
 * The assistant as a whole surface: a title that opens the other conversations, the thread and the
 * question field. It fills its container: a page (`buddy`) or a side column (`wiki`).
 *
 * Answers never go past the reader's place: `assistant.turn` in main clamps its tools and citations.
 *
 * To lay the pieces out yourself (a page with the conversations in its side panel), call
 * `useConversation` and render `<ConversationView chat={chat} size="page" />` and `<ThreadRows>`.
 */

import * as React from "react";
import { ExternalLink, Plus, X } from "@/components/icons";
import type { AssistantSeed } from "@shared/assistant/types";
import type { ParaRef } from "@shared/pipeline/types";
import type { OpenAssistantRequest } from "@/lib/assistant/open";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { AssistantUIProvider, defaultReveal } from "./context";
import { ConversationComposer } from "./ConversationComposer";
import { QuickActions } from "./QuickActions";
import { Thread, type ThreadSize } from "./Thread";
import { ThreadList } from "./ThreadList";
import { useConversation, type Conversation } from "./useConversation";

export type AssistantHost = "buddy" | "wiki";

interface LinkProps {
  /** Open an entity (its card or wiki page). Without it, names in answers aren't links. */
  onOpenEntity?: (entityId: string) => void;
  /** Go to a cited paragraph (default: open the book there). */
  onReveal?: (ref: ParaRef) => void;
}

export interface ConversationViewProps extends LinkProps {
  chat: Conversation;
  size?: ThreadSize;
  bookTitle?: string;
  /** How far answers may go: "Chapter 12" or "page 79". */
  frontierLabel?: string;
  /** Shown over the question field, once a conversation is going. */
  suggestions?: React.ReactNode;
  className?: string;
}

/** The thread (or what to ask first) over the question field. */
export function ConversationView({ chat, size = "column", bookTitle, frontierLabel, suggestions, onOpenEntity, onReveal, className }: ConversationViewProps) {
  const { filePath } = chat;
  const ui = React.useMemo(
    () => ({ filePath, reveal: onReveal ?? defaultReveal(filePath), ...(onOpenEntity ? { openEntity: onOpenEntity } : {}) }),
    [filePath, onReveal, onOpenEntity],
  );
  const measure = size === "page" ? "mx-auto w-full max-w-170" : undefined;
  const limit = frontierLabel ? `Knows the story up to ${frontierLabel} and nothing after it.` : "Knows the story as far as you have read.";

  return (
    <AssistantUIProvider value={ui}>
      <div className={cn("flex min-h-0 flex-1 flex-col", className)}>
        {!chat.available ? (
          <p className="flex-1 p-8 text-base text-label-secondary">Questions are answered in the Codex app.</p>
        ) : chat.messages.length === 0 ? (
          <div className="flex min-h-0 flex-1 flex-col justify-end overflow-y-auto px-5 py-5">
            <div className={measure}>
              <h2 className={cn("font-display font-bold text-balance text-label", size === "page" ? "text-2xl tracking-tight" : "text-xl")}>
                {bookTitle ? `What would you like to know about ${bookTitle}?` : "What would you like to know?"}
              </h2>
              <QuickActions onPick={chat.quick} disabled={chat.busy} className="mt-5" />
            </div>
          </div>
        ) : (
          <Thread messages={chat.messages} streamText={chat.streamText} onDecide={chat.decide} onRetry={(t) => chat.ask(t)} size={size} contentClassName={measure} />
        )}
        <footer className={cn("shrink-0", size === "page" ? "px-5 pt-3 pb-4" : "px-4 pt-3 pb-4")}>
          <div className={measure}>
            {suggestions && chat.messages.length > 0 && !chat.busy && <div className="mb-3 flex flex-wrap gap-2">{suggestions}</div>}
            <ConversationComposer chat={chat} />
            <p className="mt-3 text-center text-xs text-label-secondary">{limit}</p>
          </div>
        </footer>
      </div>
    </AssistantUIProvider>
  );
}

export interface AssistantPanelProps extends LinkProps {
  host: AssistantHost;
  filePath: string;
  bookTitle?: string;
  /** What the first question is about. Prefer `request` from `openAssistant`. */
  seed?: AssistantSeed;
  /** Latest `openAssistant()` request for this panel (handled once per `request.id`). */
  request?: OpenAssistantRequest | null;
  /** Continue this conversation. */
  threadId?: string | null;
  frontierLabel?: string;
  onClose?: () => void;
  /** Go on with the open conversation on the Buddy page. */
  onDetach?: (threadId: string | null) => void;
  className?: string;
}

export function AssistantPanel({
  host, filePath, bookTitle, seed, request, threadId, frontierLabel, onClose, onDetach, onOpenEntity, onReveal, className,
}: AssistantPanelProps) {
  const chat = useConversation({ filePath, threadId, seed, request });
  const { focusComposer } = chat;
  React.useEffect(() => focusComposer(), [focusComposer]);
  const page = host === "buddy";

  return (
    <section aria-label="Ask about the story" className={cn("flex h-full w-full min-w-0 flex-col text-label", className)}>
      <header className={cn("flex h-14 shrink-0 items-center gap-1 border-b border-separator pr-3", page ? "pl-8" : "pl-5")}>
        <div className="min-w-0 flex-1">
          <ThreadList
            threads={chat.threads}
            activeId={chat.thread?.id ?? null}
            title={chat.thread?.title ?? "New conversation"}
            onSelect={chat.selectThread}
            onNew={chat.startNew}
            onDelete={(id) => void chat.removeThread(id)}
          />
        </div>
        {chat.messages.length > 0 && <HeaderButton label="New conversation" onClick={chat.startNew}><Plus /></HeaderButton>}
        {onDetach && <HeaderButton label="Open in Buddy" onClick={() => onDetach(chat.thread?.id ?? null)}><ExternalLink /></HeaderButton>}
        {onClose && <HeaderButton label="Close" onClick={onClose}><X /></HeaderButton>}
      </header>
      <ConversationView chat={chat} size={page ? "page" : "column"} bookTitle={bookTitle} frontierLabel={frontierLabel} onOpenEntity={onOpenEntity} onReveal={onReveal} />
    </section>
  );
}

export function HeaderButton({ label, onClick, children, ...props }: { label: string; onClick: () => void; children: React.ReactNode } & Pick<React.ComponentProps<"button">, "aria-pressed">) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button size="icon" variant="ghost" aria-label={label} onClick={onClick} {...props}>{children}</Button>
        </TooltipTrigger>
        <TooltipContent className="z-[120]">{label}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
