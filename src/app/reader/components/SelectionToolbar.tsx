"use client";

import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";
import { Check } from "@/components/icons";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { readerParked } from "@/lib/shell/reader-session";
import { cn } from "@/lib/utils";
import type { SelectionActions, SelectionPayload } from "@/lib/assistant/selection";
import { HighlightActions } from "./notes/HighlightActions";

interface SelectionToolbarProps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  filePath: string;
  chapterId: string | null;
  chapterIndex: number;
  /** Assistant / Define / Who's this / quote / vocabulary actions (`createSelectionActions`). */
  actions: SelectionActions;
  onPlayFromParagraph?: (paraIndex: number) => void;
}

interface ToolbarState {
  text: string;
  x: number;
  y: number;
  paraIndex: number;
  /** No room above (the page is clipped at its top edge): the bar hangs below the selection. */
  below: boolean;
  /** Container width when the selection was made (for clamping). */
  containerWidth: number;
  /** Null for text that isn't a book paragraph (e.g. a "what if" continuation). */
  payload: SelectionPayload | null;
}

/** The sentence around `start..end` of `text` (never past the paragraph). */
export function sentenceAround(text: string, start: number, end: number): string {
  const before = text.slice(0, Math.max(0, start));
  const sStart = Math.max(before.search(/[^.!?…]*$/), 0);
  const afterIdx = text.slice(end).search(/[.!?…](?=\s|["”’)]|$)/);
  const sEnd = afterIdx < 0 ? text.length : end + afterIdx + 1;
  return text.slice(sStart, sEnd).replace(/\s+/g, " ").trim();
}

const wordCount = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;
/** Height the bar needs above a selection (40px + gap). */
const BAR_ROOM = 48;
/** Looks like a name: 1–4 words, each capitalised (no sentence punctuation). */
const looksLikeName = (s: string) =>
  wordCount(s) <= 4 && !/[.!?,;:"“”]/.test(s) && s.trim().split(/\s+/).every((w) => /^\p{Lu}/u.test(w));

/**
 * What can be done with the selected text, in a small menu bar beside it: highlight, Copy, Define,
 * Read, Ask, Quote, plus Who's this? on names. Only what makes sense for the selection is shown.
 * Payloads carry a ParaRef, never an index.
 */
export function SelectionToolbar({ containerRef, filePath, chapterId, chapterIndex, actions, onPlayFromParagraph }: SelectionToolbarProps) {
  const [state, setState] = useState<ToolbarState | null>(null);
  const [copied, setCopied] = useState(false);
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarWidth, setToolbarWidth] = useState(0);

  const dismiss = useCallback(() => {
    setState(null);
    setCopied(false);
  }, []);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleMouseUp = (e: MouseEvent) => {
      if (readerParked()) return;
      if (toolbarRef.current?.contains(e.target as Node)) return;
      setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || !sel.toString().trim()) {
          setState(null);
          setCopied(false);
          return;
        }
        const range = sel.getRangeAt(0);
        if (!container.contains(range.commonAncestorContainer)) return;
        const rect = range.getBoundingClientRect();
        const containerRect = container.getBoundingClientRect();
        // Scrolling, the text reaches past the window it is seen through.
        const view = (container.closest(".reader-content") ?? container).getBoundingClientRect();
        const roomAbove = rect.top - Math.max(containerRect.top, view.top);
        if (rect.bottom < containerRect.top || rect.top > containerRect.bottom) return;

        const startEl = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement;
        const paraEl = startEl?.closest<HTMLElement>("[data-para-idx]") ?? null;
        const paraIndex = paraEl ? parseInt(paraEl.getAttribute("data-para-idx") ?? "0", 10) : 0;
        const paraId = paraEl?.getAttribute("data-para-id") ?? null;
        const text = sel.toString().trim();

        let payload: SelectionPayload | null = null;
        if (paraEl && paraId && chapterId) {
          // Offset of the selection inside the paragraph's visible text → its sentence.
          const pre = document.createRange();
          pre.selectNodeContents(paraEl);
          pre.setEnd(range.startContainer, range.startOffset);
          const startOff = pre.toString().length;
          const paraText = paraEl.textContent ?? "";
          payload = {
            ref: { filePath, chapterId, paraId },
            text,
            sentence: sentenceAround(paraText, startOff, startOff + sel.toString().length) || text,
            rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
            chapterIndex,
          };
        }

        setState({
          text,
          x: rect.left + rect.width / 2 - containerRect.left,
          y: roomAbove < BAR_ROOM
            ? Math.min(rect.bottom, view.bottom - BAR_ROOM - 8) - containerRect.top + 8
            : rect.top - containerRect.top - 8,
          below: roomAbove < BAR_ROOM,
          paraIndex,
          containerWidth: container.clientWidth,
          payload,
        });
        setCopied(false);
      }, 10);
    };

    document.addEventListener("mouseup", handleMouseUp);
    return () => document.removeEventListener("mouseup", handleMouseUp);
  }, [containerRef, filePath, chapterId, chapterIndex]);

  // Dismiss on escape or scroll
  useEffect(() => {
    if (!state) return;

    // Capture phase + preventDefault: Esc dismisses the selection and nothing else.
    const handleKeyDown = (e: KeyboardEvent) => {
      if (readerParked() || e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      dismiss();
      window.getSelection()?.removeAllRanges();
    };

    const handleWheel = () => dismiss();

    window.addEventListener("keydown", handleKeyDown, { capture: true });
    containerRef.current?.addEventListener("wheel", handleWheel);
    const containerEl = containerRef.current;

    return () => {
      window.removeEventListener("keydown", handleKeyDown, { capture: true });
      containerEl?.removeEventListener("wheel", handleWheel);
    };
  }, [state, dismiss, containerRef]);

  // Measure the real bar so clamping matches the labeled buttons.
  useLayoutEffect(() => {
    if (state && toolbarRef.current) setToolbarWidth(toolbarRef.current.offsetWidth);
  }, [state, copied]);

  if (!state) return null;

  const handleCopy = async () => {
    await navigator.clipboard.writeText(state.text);
    setCopied(true);
    setTimeout(() => { dismiss(); window.getSelection()?.removeAllRanges(); }, 500);
  };

  const done = () => {
    dismiss();
    window.getSelection()?.removeAllRanges();
  };
  const run = (fn?: (p: SelectionPayload) => void) => () => {
    if (fn && state.payload) fn(state.payload);
    done();
  };

  const handlePlay = () => {
    onPlayFromParagraph?.(state.paraIndex);
    done();
  };

  const p = state.payload;
  const words = wordCount(state.text);
  const show = {
    define: !!p && !!actions.onDefine && words <= 4,
    ask: !!p && !!actions.onAsk,
    // Single words are for Define.
    simplify: !!p && !!actions.onSimplify && words > 4,
    whoIs: !!p && !!actions.onWhoIs && looksLikeName(state.text),
    quote: !!p && !!actions.onSaveQuote,
  };

  // Keep the bar inside the container (estimate until the first measure lands).
  const actionCount = 1 + (onPlayFromParagraph ? 1 : 0) + Object.values(show).filter(Boolean).length;
  const width = toolbarWidth || actionCount * 60;
  const containerWidth = state.containerWidth || 800;
  const clampedX = width > containerWidth ? containerWidth / 2 : Math.max(width / 2, Math.min(state.x, containerWidth - width / 2));

  return (
    <div
      ref={toolbarRef}
      style={{
        position: "absolute",
        left: `${clampedX}px`,
        top: `${state.y}px`,
        transform: state.below ? "translateX(-50%)" : "translate(-50%, -100%)",
        zIndex: 50,
      }}
    >
      <div
        role="toolbar"
        aria-label="Selection actions"
        className="glass-menu flex h-11 animate-fade-in items-center gap-0.5 rounded-xl p-1 text-label"
        // Keep the text selected while pressing a button.
        onMouseDown={(e) => e.preventDefault()}
      >
          {p && actions.onHighlight && <HighlightActions onHighlight={(color) => { actions.onHighlight?.(p, color); done(); }} />}
          <ToolbarButton label="Copy" hint="Copy selection" onClick={handleCopy} active={copied}>
            {copied && <Check className="size-4 text-success" />}
            {copied ? "Copied" : "Copy"}
          </ToolbarButton>
          {show.define && <ToolbarButton label="Define" hint="Define or translate" onClick={run(actions.onDefine)} />}
          {onPlayFromParagraph && (
            <ToolbarButton label="Read" hint="Read aloud from here" onClick={handlePlay} />
          )}
          {show.ask && <ToolbarButton label="Ask" hint="Ask the assistant about this" onClick={run(actions.onAsk)} />}
          {show.simplify && <ToolbarButton label="Simplify" hint="Rewrite in plain language" onClick={run(actions.onSimplify)} />}
          {show.whoIs && <ToolbarButton label="Who’s this?" hint="What the book has said so far" onClick={run(actions.onWhoIs)} />}
          {show.quote && <ToolbarButton label="Quote" hint="Save to quotes" onClick={run(actions.onSaveQuote)} />}
      </div>
    </div>
  );
}

function ToolbarButton({ label, hint, onClick, active, children }: {
  label: string;
  hint: string;
  onClick: () => void;
  active?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={hint}
          onClick={onClick}
          className={cn(
            "focus-ring inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-md px-2.5 text-sm font-medium text-label transition-colors duration-150 hover:bg-fill-secondary",
            active && "text-success",
          )}
        >
          {children ?? label}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={8}>{hint}</TooltipContent>
    </Tooltip>
  );
}
