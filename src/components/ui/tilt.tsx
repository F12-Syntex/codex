"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

/** Covers sit flat in Studio. Kept as a plain wrapper until its last call site is gone. */
export function Tilt({ maxTilt: _m, glare: _g, hoverScale: _h, className, ...props }: React.ComponentProps<"div"> & { maxTilt?: number; glare?: boolean; hoverScale?: number }) {
  return <div className={cn("relative", className)} {...props} />;
}

export default Tilt;
