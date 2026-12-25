"use client";

/** The question field of a conversation, with what the question is about and any error above it. */

import * as React from "react";
import { X } from "@/components/icons";
import { cn } from "@/lib/utils";
import { Composer } from "./Composer";
import { useEntityNames } from "./context";
import type { Conversation } from "./useConversation";

export function ConversationComposer({ chat, placeholder = "Ask about the story", className }: {
  chat: Conversation;
  placeholder?: string;
  className?: string;
}) {
  const { about } = chat;
  const names = useEntityNames(chat.filePath, about?.entityId ? [about.entityId] : []);
  const label = about?.selection ? about.selection.text : about?.entityId ? `About ${names[about.entityId] ?? "this"}` : null;
  return (
    <div className={className}>
      {chat.error && <p role="alert" className="mb-2 px-1 text-xs text-danger">{chat.error}</p>}
      {label && (
        <div className="mb-2 flex items-start gap-2 rounded-lg bg-fill-tertiary py-2 pr-1.5 pl-3">
          <p className={cn("line-clamp-2 min-w-0 flex-1 text-sm text-label-secondary", about?.selection && "font-book")}>{label}</p>
          <button
            type="button"
            aria-label="Ask without this"
            onClick={chat.clearAbout}
            className="focus-ring inline-flex size-6 shrink-0 items-center justify-center rounded-sm text-label-secondary hover:bg-fill-secondary hover:text-label"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
      <Composer
        inputRef={chat.inputRef}
        value={chat.draft}
        onValueChange={chat.setDraft}
        onSend={() => chat.ask()}
        onStop={chat.stop}
        busy={chat.busy}
        disabled={!chat.available}
        placeholder={about?.selection ? "Ask about this passage" : placeholder}
      />
    </div>
  );
}
