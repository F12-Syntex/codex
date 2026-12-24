"use client";

/** SearchField — an 8px-cornered field with a leading glass and a clear button. Escape clears it. */

import * as React from "react";
import { Search, X } from "@/components/icons";
import { cn } from "@/lib/utils";

export interface SearchFieldProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** Right-hand slot shown while empty (e.g. a <Kbd> hint or result count). */
  trailing?: React.ReactNode;
  autoFocus?: boolean;
  className?: string;
  inputClassName?: string;
}

export const SearchField = React.forwardRef<HTMLInputElement, SearchFieldProps>(function SearchField(
  { value, onChange, placeholder = "Search", trailing, autoFocus, className, inputClassName },
  forwardedRef,
) {
  const innerRef = React.useRef<HTMLInputElement>(null);
  React.useImperativeHandle(forwardedRef, () => innerRef.current as HTMLInputElement);

  return (
    <label
      className={cn(
        "relative flex h-9 w-full cursor-text items-center gap-2 rounded-md bg-fill-secondary px-3 transition-[background-color,box-shadow] duration-150 hover:bg-fill",
        "focus-within:bg-fill-secondary focus-within:shadow-[0_0_0_2px_var(--accent-brand)]",
        className,
      )}
    >
      <Search className="size-4 shrink-0 text-label-secondary" />
      <input
        ref={innerRef}
        type="text"
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.stopPropagation();
            onChange("");
          }
        }}
        className={cn(
          "min-w-0 flex-1 bg-transparent text-sm text-label outline-none placeholder:text-label-tertiary select-text",
          inputClassName,
        )}
      />
      {value ? (
        <button
          type="button"
          aria-label="Clear search"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            onChange("");
            innerRef.current?.focus();
          }}
          className="focus-ring pressable flex size-4 shrink-0 items-center justify-center rounded-full bg-label-tertiary text-canvas hover:bg-label-secondary"
        >
          <X className="size-3" strokeWidth={2.75} />
        </button>
      ) : (
        trailing
      )}
    </label>
  );
});

export default SearchField;
