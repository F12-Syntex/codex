import { ChevronRight } from "@/components/icons";

/** One thing to ask or open, as a row of the help column. */
export function AskRow({ children, note, disabled, onClick }: { children: React.ReactNode; note?: React.ReactNode; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="group focus-ring -mx-2 flex min-h-8 w-[calc(100%+1rem)] items-center gap-3 rounded-md px-2 py-1 text-left text-sm text-label-secondary transition-colors duration-150 enabled:hover:bg-fill-tertiary enabled:hover:text-label"
    >
      <span className="min-w-0 flex-1">
        <span className={note ? "block font-semibold text-label" : "block"}>{children}</span>
        {note && <span className="block text-xs">{note}</span>}
      </span>
      {!disabled && <ChevronRight className="size-3.5 shrink-0" />}
    </button>
  );
}
