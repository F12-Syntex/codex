"use client";

/**
 * The column beside the page: who and what is on it, what to ask about it, and the answers. It follows
 * the page as it turns. The last question stays here; the whole conversation, the other conversations
 * and the recap open in its place, with a way back.
 */

import * as React from "react";
import { ChevronLeft, ExternalLink, Headphones, HelpChat, Plus, Square, X } from "@/components/icons";
import type { SceneModel } from "@shared/scene/types";
import type { ParaRef } from "@shared/pipeline/types";
import { QUICK_ACTIONS } from "@shared/assistant/quick-actions";
import { AssistantUIProvider, ConversationComposer, HeaderButton, Messages, Thread, ThreadRows, useConversation } from "@/components/assistant";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useBookAIPrefs } from "@/lib/ai/chapters";
import type { OpenAssistantRequest } from "@/lib/assistant/open";
import type { CompanionView } from "@/components/companion/ReaderCompanions";
import { AskRow } from "./AskRow";
import { RecapBody, useRecapReader } from "./RecapBody";
import { RememberTools } from "./RememberTools";
import { SceneSections, sceneIsEmpty, type SceneActions } from "./sections";
import { suggestionsFor } from "./suggestions";

export interface HelpColumnProps {
  filePath: string;
  bookTitle?: string;
  /** 0-based chapter on screen. */
  chapterIndex: number;
  /** Where the page starts and what it says (its visible paragraphs), for "Explain this page". */
  page?: { ref: ParaRef; text: string } | null;
  /** What `useSceneCompanion` found on the visible page; null while there is nothing to say. */
  scene: SceneModel | null;
  actions: SceneActions;
  /** `!prefs || prefs.knowledge`. */
  wikiEnabled: boolean;
  /** Turn the wiki on for this book. Omit without a working key. */
  onEnableWiki?: () => void;
  /** Go to the Formatting tab, where the AI features and the key live. */
  onOpenFormatting: () => void;
  /** How far answers may go, for the composer: "page 79" or "Chapter 5" → "Ask, up to page 79". */
  upTo?: string;
  /** Latest request, from `useAssistantRequests(filePath, openHelp)`. */
  request?: OpenAssistantRequest | null;
  onReveal: (ref: ParaRef) => void;
  /** An entity named in an answer: open its card. */
  onOpenEntity: (entityId: string, rect?: DOMRect) => void;
  /** Go on with the conversation on the Buddy page. */
  onOpenBuddy?: (threadId: string | null) => void;
  /** Check-in, saved questions, series catch-up. */
  onOpenCompanion?: (view: CompanionView) => void;
  /** Voice settings, so the recap can be listened to. */
  speech?: { voice: string; rate: number; pitch: number; volume: number };
  /** The recap is about to be read aloud: silence the book. */
  onListen?: () => void;
  onClose: () => void;
}

type View = "page" | "conversation" | "list" | "recap";

/** The open conversation of each book, so closing the column doesn't lose it. */
const lastThread = new Map<string, string | null>();

export function HelpColumn({
  filePath, bookTitle, chapterIndex, page, scene, actions, wikiEnabled, onEnableWiki, onOpenFormatting, upTo, request,
  onReveal, onOpenEntity, onOpenBuddy, onOpenCompanion, speech, onListen, onClose,
}: HelpColumnProps) {
  const [view, setView] = React.useState<View>("page");
  const [resumed] = React.useState(() => lastThread.get(filePath) ?? null);
  const chat = useConversation({ filePath, threadId: resumed, request });
  const threadId = chat.thread?.id ?? null;
  React.useEffect(() => { if (threadId) lastThread.set(filePath, threadId); }, [filePath, threadId]);

  // A question from the text or a card is answered on the page view.
  const [seen, setSeen] = React.useState(request?.id);
  if (request && request.id !== seen) {
    setSeen(request.id);
    setView("page");
  }

  const ui = React.useMemo(() => ({ filePath, reveal: onReveal, openEntity: onOpenEntity }), [filePath, onReveal, onOpenEntity]);
  const { messages } = chat;
  const lastQuestion = messages.findLastIndex((m) => m.role === "user");
  const latest = lastQuestion < 0 ? messages : messages.slice(lastQuestion);
  const startNew = () => {
    lastThread.delete(filePath);
    chat.startNew();
    setView("page");
  };

  // Bring a new question to the top of the column, so its answer is read from the start.
  const latestRef = React.useRef<HTMLElement>(null);
  const questionId = messages[lastQuestion]?.id;
  const asked = React.useRef(questionId);
  React.useEffect(() => {
    if (!questionId || asked.current === questionId) return;
    asked.current = questionId;
    latestRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [questionId]);

  const thread = { streamText: chat.streamText, onDecide: chat.decide, onRetry: (t: string) => chat.ask(t) };
  const back = <HeaderButton label="Back to this page" onClick={() => setView("page")}><ChevronLeft /></HeaderButton>;

  return (
    <AssistantUIProvider value={ui}>
      <aside aria-label="Help with this page" className="flex h-full w-86 shrink-0 animate-fade-in flex-col bg-surface text-label">
        <header className="mx-5 flex h-14 shrink-0 items-center gap-1 border-b border-separator">
          {view !== "page" && <span className="-ml-2.5">{back}</span>}
          <h2 className="text-title min-w-0 flex-1 truncate">
            {view === "page" ? "On this page" : view === "list" ? "Conversations" : view === "recap" ? "Last time" : chat.thread?.title ?? "Conversation"}
          </h2>
          <span className="-mr-2.5 flex">
            {(view === "conversation" || view === "list") && <HeaderButton label="New conversation" onClick={startNew}><Plus /></HeaderButton>}
            {view === "conversation" && onOpenBuddy && <HeaderButton label="Open in Buddy" onClick={() => onOpenBuddy(threadId)}><ExternalLink /></HeaderButton>}
            {view === "page" && <HeaderButton label="Conversations" onClick={() => setView("list")}><HelpChat /></HeaderButton>}
            <HeaderButton label="Close help" onClick={onClose}><X /></HeaderButton>
          </span>
        </header>

        {view === "page" && (
          <div className="min-h-0 flex-1 overflow-y-auto px-5">
            {scene && !sceneIsEmpty(scene) ? <SceneSections scene={scene} actions={actions} /> : (
              <p className="py-4 text-sm text-label-secondary">Nothing to add on this page. People, places and open questions show up here as the text mentions them.</p>
            )}
            {!wikiEnabled && (
              <section className="border-t border-separator py-4">
                <p className="text-sm text-label-secondary">Turn on the story wiki and this also says who everyone is, how they are connected and what happened last time.</p>
                <Button size="sm" variant="secondary" className="mt-3" onClick={onEnableWiki ?? onOpenFormatting}>
                  {onEnableWiki ? "Build the wiki as I read" : "Set up the AI features"}
                </Button>
              </section>
            )}
            {latest.length > 0 && (
              <section ref={latestRef} aria-label="Your last question" className="border-t border-separator py-4">
                <Messages messages={latest} {...thread} />
                {messages.length > latest.length && (
                  <Button size="xs" variant="ghost" className="mt-3 -ml-3" onClick={() => setView("conversation")}>The whole conversation</Button>
                )}
              </section>
            )}
            {chat.available && !chat.busy && (
              <section aria-label="Ask about this page" className={latest.length ? "pb-3" : "border-t border-separator pt-3 pb-3"}>
                {suggestionsFor(scene, page).map((s) => <AskRow key={s.text} onClick={() => chat.ask(s.text, s.seed ?? {}, s.seed?.selection ? "explain" : "chat")}>{s.text}</AskRow>)}
              </section>
            )}
            <section className="border-t border-separator py-4">
              <h3 className="mb-1.5 text-base font-bold">The story so far</h3>
              <AskRow onClick={() => setView("recap")}>What happened last time</AskRow>
              {/* The recap above covers "recap". */}
              {QUICK_ACTIONS.filter((q) => q.id !== "recap").map((q) => <AskRow key={q.id} disabled={!chat.available || chat.busy} onClick={() => chat.quick(q)}>{q.prompt}</AskRow>)}
            </section>
            {onOpenCompanion && (
              <section className="border-t border-separator py-4">
                <h3 className="mb-1.5 text-base font-bold">Keep it in mind</h3>
                <RememberTools filePath={filePath} chapterIndex={chapterIndex} chapterLabel={actions.chapterLabel} onOpen={onOpenCompanion} />
              </section>
            )}
          </div>
        )}

        {view === "conversation" && <Thread messages={messages} {...thread} />}

        {view === "list" && (
          <ThreadRows
            className="min-h-0 flex-1 overflow-y-auto px-3 py-3"
            threads={chat.threads}
            activeId={threadId}
            onSelect={(id) => { chat.selectThread(id); setView("conversation"); }}
            onDelete={(id) => {
              if (lastThread.get(filePath) === id) lastThread.delete(filePath);
              void chat.removeThread(id);
            }}
          />
        )}

        {view === "recap" ? <Recap filePath={filePath} bookTitle={bookTitle} speech={speech} onListen={onListen} onOpenEntity={onOpenEntity} chapterLabel={actions.chapterLabel} /> : (
          <ConversationComposer chat={chat} placeholder={upTo ? `Ask, up to ${upTo}` : "Ask, up to here"} className="shrink-0 px-4 pt-3 pb-4" />
        )}
      </aside>
    </AssistantUIProvider>
  );
}

function Recap({ filePath, bookTitle, speech, onListen, onOpenEntity, chapterLabel }: Pick<HelpColumnProps, "filePath" | "bookTitle" | "speech" | "onListen" | "onOpenEntity"> & { chapterLabel: (index: number) => string }) {
  const reader = useRecapReader({ filePath, bookTitle, shown: true, speech, onListen, chapterLabel });
  const { prefs, setPrefs } = useBookAIPrefs(filePath);
  const { markSeen } = reader.recap;
  const { data } = reader;
  React.useEffect(() => { if (data) markSeen(); }, [data, markSeen]);
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        {reader.span && <p className="mb-3 text-sm text-label-secondary">{reader.span}</p>}
        <RecapBody reader={reader} filePath={filePath} onEntityClick={onOpenEntity} />
      </div>
      <div className="mx-5 shrink-0 space-y-3 border-t border-separator py-4">
        {prefs && (
          <label className="flex cursor-pointer items-center justify-between gap-4 text-sm text-label-secondary">
            Show this when I come back after a while
            <Switch size="sm" checked={prefs.recapOnReopen} onCheckedChange={(v) => void setPrefs({ recapOnReopen: v })} />
          </label>
        )}
        {reader.canListen && (
          <Button variant="secondary" className="w-full" onClick={reader.reading ? reader.stop : reader.listen}>
            {reader.reading ? <Square className="fill-current" /> : <Headphones />}
            {reader.reading ? "Stop" : "Listen to it"}
          </Button>
        )}
      </div>
    </>
  );
}
