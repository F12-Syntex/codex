"use client";

import * as React from "react";

/** A plain message in place of a page's content. */
export function Notice({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="max-w-lg pt-4">
      <h2 className="text-title text-label">{title}</h2>
      <p className="mt-2 text-base text-pretty text-label-secondary">{children}</p>
      {action && <div className="mt-5 flex flex-wrap gap-2">{action}</div>}
    </div>
  );
}
