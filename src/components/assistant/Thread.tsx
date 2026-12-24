"use client";

/**
 * The conversation. `column`: the question is a heading over its answer, for the narrow help column.
 * `page`: questions sit in a bubble on the right and answers are set like a book.
 */

import * as React from "react";
import { AlertCircle, RotateCcw } from "@/components/icons";
import type { AssistantMessage, Citation, MessageBlock } from "@shared/assistant/types";
import { Button } from "@/components/ui/button";
import { ShimmerText } from "@/components/ui/shimmer-text";
import { cn } from "@/lib/utils";
import { CitationChip } from "./CitationChip";
import { MessageRenderer } from "./MessageRenderer";
import { ProposalCard } from "./ProposalCard";
import { useAssistantUI, useEntityNames } from "./context";

export type ThreadSize = "column" | "page";

const markdownOf = (blocks: MessageBlock[]) => blocks.map((b) => (b.type === "markdown" ? b.text : "")).filter(Boolean).join("\n\n");

const SHOWN_SOURCES = 3;
const ANSWER: Record<ThreadSize, string> = { column: "text-base", page: "font-book text-xl font-normal leading-7.5" };

function Sources({ citations }: { citations: Citation[] }) {
  const [all, setAll] = React.useState(false);
  if (citations.length === 0) return null;
  const more = citations.length - SHOWN_SOURCES;
  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {(all ? citations : citations.slice(0, SHOWN_SOURCES)).map((c) => <CitationChip key={`${c.ref.chapterId}:${c.ref.paraId}`} citation={c} />)}
      {more > 0 && !all && <Button size="xs" variant="ghost" className="h-8" onClick={() => setAll(true)}>{more} more</Button>}
    </div>
  );
}

function UserTurn({ m, size }: { m: AssistantMessage; size: ThreadSize }) {
  const { filePath } = useAssistantUI();
  const names = useEntityNames(filePath, m.blocks.flatMap((b) => (b.type === "entity" ? [b.entityId] : [])));
  const text = markdownOf(m.blocks);
  const page = size === "page";
  return (
    <div className={cn("flex flex-col gap-1.5", page && "items-end")}>
      {m.blocks.map((b, i) =>
        b.type === "passage" ? (
          <blockquote key={i} className={cn("line-clamp-4 border-l-2 border-separator-strong pl-3 font-book text-sm font-normal text-label-secondary", page && "max-w-[85%]")}>{b.text}</blockquote>
        ) : b.type === "entity" ? (
          <p key={i} className="text-xs text-label-secondary">About {names[b.entityId] ?? "this"}</p>
        ) : null,
      )}
      {text && (page
        ? <p className="max-w-[85%] rounded-2xl rounded-br-xs bg-elevated px-4 py-2.5 text-base whitespace-pre-wrap text-label">{text}</p>
        : <h3 className="text-base font-bold whitespace-pre-wrap text-label">{text}</h3>)}
    </div>
  );
}

function AssistantTurn({ m, size, streamText, onDecide, onRetry }: {
  m: AssistantMessage;
  size: ThreadSize;
  streamText?: string;
  onDecide: (messageId: string, d: "apply" | "reject") => Promise<unknown>;
  onRetry?: () => void;
}) {
  if (m.status === "streaming") {
    return streamText
      ? <MessageRenderer text={streamText} className={ANSWER[size]} />
      : <p role="status" className="text-base"><ShimmerText>Looking through what you’ve read</ShimmerText></p>;
  }
  const text = markdownOf(m.blocks);
  const cancelled = m.error?.code === "cancelled";
  return (
    <div>
      {text && <MessageRenderer text={text} citations={m.citations} className={ANSWER[size]} />}
      {m.proposal && <ProposalCard proposal={m.proposal} onDecide={(d) => onDecide(m.id, d)} />}
      {m.status === "error" ? (
        <div role={cancelled ? undefined : "alert"} className={cn("flex items-center gap-2 text-sm", text && "mt-2", cancelled ? "text-label-secondary" : "text-danger")}>
          {!cancelled && <AlertCircle className="size-4.5 shrink-0" />}
          <span className="min-w-0 flex-1">{cancelled ? "Stopped." : m.error?.message ?? "Something went wrong. Try again."}</span>
          {onRetry && <Button size="xs" variant="secondary" onClick={onRetry}><RotateCcw />Try again</Button>}
        </div>
      ) : (
        <Sources citations={m.citations} />
      )}
    </div>
  );
}

export interface MessagesProps {
  messages: AssistantMessage[];
  streamText: string;
  onDecide: (messageId: string, d: "apply" | "reject") => Promise<unknown>;
  onRetry?: (text: string) => void;
  size?: ThreadSize;
  className?: string;
}

/** The turns alone, for a host that scrolls them with other things. */
export function Messages({ messages, streamText, onDecide, onRetry, size = "column", className }: MessagesProps) {
  return (
    <div className={cn("flex flex-col", className)}>
      {messages.map((m, i) => {
        const gap = m.role === "user" ? (i ? (size === "page" ? "mt-9" : "mt-6 border-t border-separator pt-5") : "") : size === "page" ? "mt-6" : "mt-1.5";
        const prev = m.role === "user" ? undefined : messages.slice(0, i).reverse().find((x) => x.role === "user");
        const again = prev ? markdownOf(prev.blocks) : "";
        return (
          <div key={m.id} data-message={m.role} className={cn("select-text", gap)}>
            {m.role === "user" ? <UserTurn m={m} size={size} /> : (
              <AssistantTurn
                m={m}
                size={size}
                streamText={m.status === "streaming" ? streamText : undefined}
                onDecide={onDecide}
                onRetry={onRetry && again && i === messages.length - 1 ? () => onRetry(again) : undefined}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

export interface ThreadProps extends MessagesProps {
  /** Classes for the message column inside the scroller (a reading measure). */
  contentClassName?: string;
  children?: React.ReactNode;
}

/** The turns in a scroller that follows the answer unless the reader scrolled up. */
export function Thread({ className, contentClassName, children, ...messages }: ThreadProps) {
  const scroller = React.useRef<HTMLDivElement>(null);
  const stick = React.useRef(true);

  const onScroll = () => {
    const el = scroller.current;
    if (el) stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
  };
  // A new question always scrolls to the bottom.
  const lastUser = messages.messages.findLast((m) => m.role === "user")?.id;
  React.useEffect(() => { stick.current = true; }, [lastUser]);
  React.useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages.messages, messages.streamText, lastUser]);

  return (
    <div ref={scroller} onScroll={onScroll} className={cn("min-h-0 flex-1 overflow-y-auto px-5 py-5", className)}>
      <div className={contentClassName}>
        <Messages {...messages} />
        {children}
      </div>
    </div>
  );
}
