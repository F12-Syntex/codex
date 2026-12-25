"use client";

import * as React from "react";
import { bookPlane, useBookColor } from "@/lib/shell/book-color";
import { cn } from "@/lib/utils";
import { useWiki } from "./wiki-context";

/** The top of every wiki page, in the book's colour. */
export function WikiHero({ line, title, children, actions }: { line: string; title: string; children?: React.ReactNode; actions?: React.ReactNode }) {
  const { item } = useWiki();
  const color = useBookColor(item.cover);
  return (
    <header {...bookPlane(color)} className={cn("-mx-8 flex min-h-53 flex-col justify-end px-8 py-8", color ? "book-plane" : "bg-surface")}>
      <p className="text-headline text-label">{line}</p>
      <h1 className="mt-1.5 text-large-title [overflow-wrap:anywhere] text-label">{title}</h1>
      {children && <div className="mt-3 max-w-[52ch] text-lg text-pretty text-label">{children}</div>}
      {actions && <div className="mt-5 flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
