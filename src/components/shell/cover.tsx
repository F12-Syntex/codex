"use client";

import * as React from "react";
import { useTheme } from "@/lib/use-app-theme";
import { cn } from "@/lib/utils";

/** A 2:3 cover. Without a picture: the title on the book's plain colour. Size it with the width. */
export const Cover = React.memo(function Cover({ src, title, className }: { src: string; title: string; className?: string }) {
  const [failed, setFailed] = React.useState<string | null>(null);
  const sharp = useTheme().coverStyle === "sharp";
  return (
    <span className={cn("cover-edge relative block aspect-2/3 shrink-0 overflow-hidden rounded-sm bg-fill-secondary", className, sharp && "rounded-none")}>
      {src && failed !== src ? (
        <img src={src} alt="" draggable={false} loading="lazy" decoding="async" onError={() => setFailed(src)} className="size-full object-cover" />
      ) : (
        <span aria-hidden className="absolute inset-0 grid place-items-center overflow-hidden p-[8%] text-center font-display text-2xs font-bold text-balance text-label-secondary">
          {title.slice(0, 60)}
        </span>
      )}
    </span>
  );
});
