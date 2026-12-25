"use client";

/**
 * The question field: a pill that grows with the question. Enter sends, Shift+Enter starts a line, and
 * the send button becomes Stop while an answer is on its way. Enter while composing (IME) never sends.
 */

import * as React from "react";
import { Send, Square } from "@/components/icons";
import { cn } from "@/lib/utils";

const MAX_HEIGHT = 140;

export interface ComposerProps {
  value: string;
  onValueChange: (v: string) => void;
  onSend: () => void;
  onStop?: () => void;
  busy?: boolean;
  disabled?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
  /** Shown inside the field, before the text. */
  leading?: React.ReactNode;
  className?: string;
  inputRef?: React.Ref<HTMLTextAreaElement>;
}

export function Composer({
  value, onValueChange, onSend, onStop, busy = false, disabled = false, placeholder = "Ask about the story",
  autoFocus, leading, className, inputRef,
}: ComposerProps) {
  const ref = React.useRef<HTMLTextAreaElement | null>(null);
  const [multiline, setMultiline] = React.useState(false);
  const canSend = value.trim().length > 0 && !disabled && !busy;

  React.useImperativeHandle(inputRef, () => ref.current as HTMLTextAreaElement, []);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    const h = Math.min(el.scrollHeight, MAX_HEIGHT);
    el.style.height = `${h}px`;
    el.style.overflowY = el.scrollHeight > MAX_HEIGHT ? "auto" : "hidden";
     
    setMultiline(h > 24);
  }, [value]);

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canSend) onSend();
    }
  };

  const stop = busy && !!onStop;
  return (
    <div
      className={cn(
        "flex min-h-11 items-end gap-2 bg-fill-secondary py-1.5 pr-1.5 pl-4 transition-shadow duration-150",
        "focus-within:shadow-[inset_0_0_0_2px_var(--accent-brand)]",
        multiline ? "rounded-2xl" : "rounded-full",
        disabled && "opacity-60",
        className,
      )}
    >
      {leading}
      <textarea
        ref={ref}
        value={value}
        rows={1}
        autoFocus={autoFocus}
        disabled={disabled}
        onChange={(e) => onValueChange(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder={placeholder}
        aria-label="Your question"
        className="block min-w-0 flex-1 resize-none self-center bg-transparent text-base leading-5 text-label outline-none placeholder:text-label-secondary disabled:cursor-not-allowed"
      />
      <button
        type="button"
        onClick={stop ? onStop : onSend}
        disabled={!stop && !canSend}
        aria-label={stop ? "Stop answering" : "Send"}
        className={cn(
          "focus-ring inline-flex size-8 shrink-0 items-center justify-center rounded-full transition-colors duration-150",
          stop || canSend ? "text-brand hover:bg-fill-tertiary" : "text-label-secondary",
        )}
      >
        {stop ? <Square className="size-3.5 fill-current" /> : <Send className="size-5" />}
      </button>
    </div>
  );
}
