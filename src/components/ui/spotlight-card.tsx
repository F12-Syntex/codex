"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/** Cards don't light up in Studio. Kept as a plain wrapper until its last call site is gone. */
export function SpotlightCard({ as: Comp = "div", size: _s, ring: _r, color: _c, className, ...props }: React.HTMLAttributes<HTMLElement> & { as?: React.ElementType; size?: number; ring?: boolean; color?: string; [key: string]: unknown }) {
  return <Comp className={cn("relative isolate", className)} {...props} />;
}

export default SpotlightCard;
