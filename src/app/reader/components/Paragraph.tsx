"use client";

import { memo, useMemo } from "react";
import { Plus, Sparkles, User } from "@/components/icons";

/*
 * One paragraph of the page. Memoised, and the `{ __html }` object is kept while the html is the
 * same: React rewrites innerHTML whenever that object's identity changes, so building it inline
 * rebuilt (and re-laid-out) the whole chapter on every page turn and every spoken paragraph, and
 * dropped the reader's text selection with it.
 */

interface ParagraphProps {
  index: number;
  paraId?: string;
  html: string;
  className?: string;
  marginBottom: number;
  textIndent?: number;
  opacity?: number;
  hasAiComment?: boolean;
  hasUserComment?: boolean;
  canAddComment?: boolean;
  /** Must be referentially stable, or every paragraph re-renders. */
  onToggleComments?: (index: number) => void;
  onToggleAdd?: (index: number) => void;
}

export const Paragraph = memo(function Paragraph({
  index,
  paraId,
  html,
  className = "comment-para-wrap",
  marginBottom,
  textIndent,
  opacity,
  hasAiComment = false,
  hasUserComment = false,
  canAddComment = false,
  onToggleComments,
  onToggleAdd,
}: ParagraphProps) {
  const inner = useMemo(() => ({ __html: html }), [html]);
  return (
    <div
      data-para-idx={index}
      data-para-id={paraId}
      className={className}
      style={{
        marginBottom: `${marginBottom}px`,
        textIndent: textIndent === undefined ? undefined : `${textIndent}px`,
        opacity,
        transition: "opacity 0.24s cubic-bezier(0.32, 0.72, 0, 1), color 0.24s cubic-bezier(0.32, 0.72, 0, 1)",
        position: "relative",
      }}
    >
      <span data-para-content dangerouslySetInnerHTML={inner} />
      {/* Comment indicator — absolutely positioned, zero layout impact */}
      {(hasAiComment || hasUserComment) && (
        <span
          className="comment-badge"
          data-comment-para={index}
          onClick={(e) => {
            e.stopPropagation();
            onToggleComments?.(index);
          }}
          style={{
            position: "absolute", left: "calc(100% + 10px)", right: "auto", top: "2px",
            display: "inline-flex", alignItems: "center", gap: "2px",
            cursor: "var(--cursor-hand)", opacity: 0.7, transition: "opacity 0.15s ease",
            zIndex: 5,
          }}
        >
          {hasAiComment && <CommentAvatar author="ai" />}
          {hasUserComment && <CommentAvatar author="user" className={hasAiComment ? "-ml-1.5" : undefined} />}
        </span>
      )}
      {/* Add comment icon — absolutely positioned, hidden until hover */}
      {canAddComment && (
        <span
          className="comment-add-btn"
          onClick={(e) => {
            e.stopPropagation();
            onToggleAdd?.(index);
          }}
          style={{
            position: "absolute", left: "calc(100% + 10px)", right: "auto", top: "2px",
            display: "inline-flex", alignItems: "center",
            cursor: "var(--cursor-hand)", opacity: 0, transition: "opacity 0.15s ease",
            zIndex: 5,
          }}
        >
          <span className="inline-flex size-5 items-center justify-center rounded-full bg-fill">
            <Plus className="size-3.5" strokeWidth={2} />
          </span>
        </span>
      )}
    </div>
  );
});

export const ImageParagraph = memo(function ImageParagraph({ index, paraId, html, marginBottom }: {
  index: number;
  paraId: string;
  html: string;
  marginBottom: number;
}) {
  const inner = useMemo(() => ({ __html: html }), [html]);
  return (
    <div
      data-para-idx={index}
      data-para-id={paraId}
      className="reader-image"
      style={{ marginBottom: `${marginBottom}px`, breakInside: "avoid" }}
      dangerouslySetInnerHTML={inner}
    />
  );
});

// ── Comment avatar (AI = accent sparkle, you = success person) ──
export function CommentAvatar({ author, className }: { author: string; className?: string }) {
  const ai = author === "ai";
  return (
    <span
      aria-label={ai ? "AI note" : "Your note"}
      className={`inline-flex size-5 shrink-0 items-center justify-center rounded-full ${
        ai ? "bg-brand text-brand-fg" : "bg-success text-brand-fg"
      } ${className ?? ""}`}
    >
      {ai
        ? <Sparkles className="size-3.5" strokeWidth={2} />
        : <User className="size-3.5" strokeWidth={2} />}
    </span>
  );
}
