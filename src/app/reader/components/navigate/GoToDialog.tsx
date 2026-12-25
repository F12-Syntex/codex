"use client";

/** Go to (Ctrl+G): a chapter number, a percentage or part of a chapter title. */

import { useId, useMemo, useState } from "react";
import { BookOpen, Percent } from "@/components/icons";
import { goToTargets, type GoToChapter, type GoToTarget } from "@shared/find/navigation";
import { GlassModal } from "@/components/ui/glass-modal";
import { SearchField } from "@/components/ui/search-field";
import { cn } from "@/lib/utils";

interface GoToDialogProps {
  open: boolean;
  chapters: readonly GoToChapter[];
  /** "You are 23% through, in Chapter 4". */
  where: string;
  onGo: (t: GoToTarget) => void;
  onClose: () => void;
}

export function GoToDialog({ open, onClose, where, ...rest }: GoToDialogProps) {
  return (
    <GlassModal open={open} onClose={onClose} title="Go to" subtitle={where} width={440} height={400}>
      <GoToBody {...rest} />
    </GlassModal>
  );
}

function GoToBody({ chapters, onGo }: Pick<GoToDialogProps, "chapters" | "onGo">) {
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const listId = useId();
  const targets = useMemo(() => goToTargets(query, chapters), [query, chapters]);
  const at = Math.min(sel, targets.length - 1);

  return (
    <GlassModal.Body className="pt-1">
      <div
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            if (targets.length > 0) setSel((at + (e.key === "ArrowDown" ? 1 : -1) + targets.length) % targets.length);
          } else if (e.key === "Enter" && targets[at]) {
            e.preventDefault();
            onGo(targets[at]);
          }
        }}
      >
        <SearchField
          autoFocus
          value={query}
          onChange={(v) => { setQuery(v); setSel(0); }}
          placeholder="Chapter number, 40%, or a title"
        />
        <div id={listId} role="listbox" aria-label="Places" className="mt-3 min-h-20">
          {targets.map((t, i) => {
            const c = chapters[t.chapterIndex];
            const Icon = t.kind === "percent" ? Percent : BookOpen;
            return (
              <button
                key={`${t.kind}${t.chapterIndex}`}
                type="button"
                role="option"
                aria-selected={i === at}
                tabIndex={-1}
                onMouseMove={() => setSel(i)}
                onClick={() => onGo(t)}
                className={cn("flex h-9 w-full items-center gap-2.5 rounded-md px-3 text-left text-sm text-label", i === at && "bg-fill-secondary")}
              >
                <Icon className={cn("size-4 shrink-0", i === at ? "text-brand" : "text-label-tertiary")} strokeWidth={1.75} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{t.kind === "percent" ? `${t.percent}% through the book` : c.title}</span>
                <span className="max-w-40 truncate text-xs tabular-nums text-label-secondary">
                  {t.kind === "percent" ? c.title : c.number !== null ? `Chapter ${c.number}` : ""}
                </span>
              </button>
            );
          })}
          {targets.length === 0 && (
            <p className="px-3 py-6 text-center text-xs text-label-secondary">
              {query.trim() ? "No chapter or place matches that." : `This book has ${chapters.length.toLocaleString()} chapters.`}
            </p>
          )}
        </div>
      </div>
    </GlassModal.Body>
  );
}
