/** One-line composer for a margin note, inside its popover. */

import { ArrowUp } from "@/components/icons";
import { cn } from "@/lib/utils";

interface CommentInputProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
}

export function CommentInput({ value, onChange, onSubmit, onCancel }: CommentInputProps) {
  const hasText = value.trim().length > 0;

  return (
    <div className="flex h-9 w-full min-w-0 flex-1 items-center gap-1 rounded-md bg-fill-secondary pl-3 pr-1 transition-shadow duration-150 focus-within:shadow-[0_0_0_2px_var(--accent-brand)]">
      <input
        type="text"
        placeholder="Add a note"
        value={value}
        autoFocus
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === "Enter" && hasText) onSubmit();
          if (e.key === "Escape") onCancel();
        }}
        className="h-full min-w-0 flex-1 bg-transparent text-sm text-label outline-none placeholder:text-label-tertiary"
      />
      <button
        type="button"
        aria-label="Add note"
        onClick={() => { if (hasText) onSubmit(); }}
        disabled={!hasText}
        className={cn(
          "focus-ring pressable inline-flex size-6 shrink-0 items-center justify-center rounded-sm transition-colors duration-150",
          hasText
            ? "bg-brand text-brand-fg"
            : "cursor-default bg-fill-tertiary text-label-quaternary",
        )}
      >
        <ArrowUp className="size-3.5" strokeWidth={2.25} />
      </button>
    </div>
  );
}
