"use client";

import { useState } from "react";
import { ImageOff } from "@/components/icons";
import type { ComicPageSize } from "@shared/comic/types";
import { cn } from "@/lib/utils";

interface ComicImageProps {
  url: string;
  /** 0-based. */
  index: number;
  /** Called with the real size once loaded (pages whose header couldn't be measured). */
  onSize?: (index: number, size: ComicPageSize) => void;
  className?: string;
  style?: React.CSSProperties;
}

/** One page. Keeps its box while loading, so nothing jumps, and says so when a page is damaged. */
export function ComicImage({ url, index, onSize, className, style }: ComicImageProps) {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  if (state === "error") {
    return (
      <div className={cn("flex flex-col items-center justify-center gap-2 bg-fill-quaternary text-label-secondary", className)} style={style}>
        <ImageOff className="size-5" strokeWidth={1.75} />
        <span className="text-sm">Page {index + 1} is damaged</span>
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element -- served by the app's own codex-page scheme
    <img
      src={url}
      alt={`Page ${index + 1}`}
      draggable={false}
      decoding="async"
      onLoad={(e) => {
        setState("ready");
        onSize?.(index, { width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight });
      }}
      onError={() => setState("error")}
      className={cn("block select-none", state === "loading" && "bg-fill-quaternary", className)}
      style={style}
    />
  );
}
