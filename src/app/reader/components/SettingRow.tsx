import type { ReactNode } from "react";
import { Keys } from "@/components/ui/kbd";

/** Name, one line of help, and the control, for the reader's right columns. */
export function SettingRow({ label, hint, keys, children }: { label: string; hint?: string; keys?: string; children: ReactNode }) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <div className="flex items-center gap-2 text-sm font-medium text-label">
          {label}
          {keys && <Keys keys={keys} />}
        </div>
        {hint && <p className="text-xs text-label-secondary">{hint}</p>}
      </div>
      {children}
    </div>
  );
}
