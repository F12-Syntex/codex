"use client";

import * as React from "react";
import { ChevronDown } from "@/components/icons";
import { cn } from "@/lib/utils";

/** A heading that opens what most readers don't need. */
export function Disclosure({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = React.useState(false);
  return (
    <section className="border-t border-separator">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="focus-ring flex h-12 w-full items-center justify-between rounded-sm text-headline text-label">
        {label}
        <ChevronDown className={cn("size-4 text-label-secondary transition-transform duration-150 ease-apple motion-reduce:transition-none", open && "rotate-180")} />
      </button>
      {open && <div className="pb-4">{children}</div>}
    </section>
  );
}
