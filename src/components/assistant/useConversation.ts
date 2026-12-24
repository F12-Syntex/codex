"use client";

/**
 * One conversation about a book: the draft, what it is about, and how questions are sent. The reader's
 * help column, the Buddy page and the wiki share it; each lays it out its own way.
 */

import * as React from "react";
import type { AssistantMode, AssistantSeed } from "@shared/assistant/types";
import type { QuickActionDef } from "@shared/assistant/quick-actions";
import type { OpenAssistantRequest } from "@/lib/assistant/open";
import { useAssistant, type AssistantState } from "@/lib/assistant/useAssistant";

/** Requests are numbered as they are made. Kept here so that opening a panel again doesn't repeat one. */
let lastHandled = 0;

export interface Conversation extends AssistantState {
  filePath: string;
  draft: string;
  setDraft: (v: string) => void;
  /** The passage or person the next question is about. */
  about: AssistantSeed | undefined;
  clearAbout: () => void;
  /** Send `text`, or the draft. */
  ask: (text?: string, seed?: AssistantSeed, mode?: AssistantMode) => void;
  quick: (action: QuickActionDef) => void;
  startNew: () => void;
  focusComposer: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
}

export function useConversation({ filePath, threadId, seed, request }: {
  filePath: string;
  /** Open this conversation first. */
  threadId?: string | null;
  seed?: AssistantSeed;
  /** Latest `openAssistant()` request; handled once per `request.id`. */
  request?: OpenAssistantRequest | null;
}): Conversation {
  const a = useAssistant({ filePath, threadId });
  const [draft, setDraft] = React.useState("");
  const [about, setAbout] = React.useState<AssistantSeed | undefined>(seed);
  const [mode, setMode] = React.useState<AssistantMode>("chat");
  const inputRef = React.useRef<HTMLTextAreaElement | null>(null);
  const focusComposer = React.useCallback(() => {
    requestAnimationFrame(() => inputRef.current?.focus({ preventScroll: true }));
  }, []);

  const { send, selectThread } = a;
  const deliver = React.useCallback((text: string, s: AssistantSeed | undefined, m: AssistantMode) => {
    const t = text.trim();
    if (!t && !s?.selection) return;
    setDraft("");
    setAbout(undefined);
    void send(t || "Explain this passage.", { ...(s ? { seed: s } : {}), mode: m });
  }, [send]);

  const ask = (text?: string, s?: AssistantSeed, m?: AssistantMode) => deliver(text ?? draft, s ?? about, m ?? mode);

  // A question about a passage or a person starts a conversation of its own.
  const hasMessages = a.messages.length > 0;
  React.useEffect(() => {
    if (!request || request.id <= lastHandled) return;
    if (request.filePath && request.filePath !== filePath) return;
    lastHandled = request.id;
    if (request.threadId) selectThread(request.threadId);
    else if (request.seed?.selection || request.seed?.entityId || request.mode !== "chat" || hasMessages) selectThread(null);
     
    setMode(request.mode);
    if (request.autoSend && (request.prompt || request.seed?.selection)) {
      deliver(request.prompt ?? "", request.seed, request.mode);
    } else {
      setAbout(request.seed);
      if (request.prompt) setDraft(request.prompt);
      focusComposer();
    }
  }, [request, filePath, hasMessages, selectThread, deliver, focusComposer]);

  const quick = (qa: QuickActionDef) => {
    const m = qa.id === "recap" ? "recap" : "chat";
    setMode(m);
    deliver(qa.prompt, { ...(about ?? {}), quickAction: qa.id }, m);
  };

  const startNew = () => {
    selectThread(null);
    setAbout(undefined);
    setMode("chat");
    setDraft("");
    focusComposer();
  };

  return { ...a, filePath, draft, setDraft, about, clearAbout: () => setAbout(undefined), ask, quick, startNew, focusComposer, inputRef };
}
