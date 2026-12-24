"use client";

/**
 * The open book, over the library. It stays mounted while parked (reading aloud behind the
 * library), hidden and inert.
 */

import * as React from "react";
import dynamic from "next/dynamic";
import type { ReaderSession } from "@/lib/shell/reader-session";
import { cn } from "@/lib/utils";

const Reader = dynamic(() => import("@/app/reader/components/Reader").then((m) => m.Reader));

export function ReaderHost({ session }: { session: ReaderSession }) {
  return (
    <div inert={!session.shown} className={cn("absolute inset-0 bg-canvas", !session.shown && "invisible")}>
      <Reader key={session.key} session={session} />
    </div>
  );
}
