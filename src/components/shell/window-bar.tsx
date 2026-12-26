"use client";

import Image from "next/image";
import { WindowControls } from "@/components/window-controls";

/** The 36px strip across the top: drags the window, names the app, holds the window buttons. */
export function WindowBar() {
  return (
    <header data-window-bar className="app-drag-region flex h-9 shrink-0 items-center justify-between bg-surface pl-4 select-none">
      <span className="flex items-center gap-2">
        <Image src="/codex-logo.svg" alt="" width={18} height={18} className="pointer-events-none size-4.5" draggable={false} priority />
        <span className="font-display text-sm font-bold text-label">Codex</span>
      </span>
      <WindowControls />
    </header>
  );
}
