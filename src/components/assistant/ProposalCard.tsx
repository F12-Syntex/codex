"use client";

/** Changes to the wiki the assistant suggests. Nothing changes until the reader says so. */

import * as React from "react";
import { Check } from "@/components/icons";
import type { WikiProposal } from "@shared/assistant/types";
import type { WikiEdit } from "@shared/knowledge/types";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useAssistantUI, useEntityNames } from "./context";

function idsOf(edits: WikiEdit[]): string[] {
  return edits.flatMap((e) => {
    switch (e.op) {
      case "update": case "delete": case "alias": return [e.id];
      case "relate": case "merge": return [e.sourceId, e.targetId];
      default: return [];
    }
  });
}

function describe(e: WikiEdit, name: (id: string) => string): React.ReactNode {
  const b = (s: string) => <span className="font-semibold text-label">{s}</span>;
  switch (e.op) {
    case "create":
      return <>Add {b(e.entry.name)} as {e.entry.type === "location" ? "a place" : /^[aeiou]/.test(e.entry.type) ? `an ${e.entry.type}` : `a ${e.entry.type}`}{e.entry.shortDescription && `: ${e.entry.shortDescription}`}</>;
    case "update": {
      const fields = Object.entries(e.fields).map(([k, v]) => `${k === "shortDescription" ? "description" : k} becomes “${String(v)}”`);
      return <>Update {b(name(e.id))}: {fields.join("; ")}</>;
    }
    case "delete":
      return <>Remove {b(name(e.id))}</>;
    case "alias":
      return <>Also call {b(name(e.id))} {e.aliases.map((a) => `“${a}”`).join(", ")}</>;
    case "relate":
      // The relation is free text from the model ("tested", "mother of"): never build a sentence.
      return <>Connect {b(name(e.sourceId))} and {b(name(e.targetId))}: {e.relation}</>;
    case "merge":
      return <>Merge {b(name(e.sourceId))} into {b(name(e.targetId))}</>;
  }
}

export interface ProposalCardProps {
  proposal: WikiProposal;
  onDecide: (decision: "apply" | "reject") => Promise<unknown> | void;
  className?: string;
}

export function ProposalCard({ proposal, onDecide, className }: ProposalCardProps) {
  const { filePath } = useAssistantUI();
  const names = useEntityNames(filePath, idsOf(proposal.edits));
  const [busy, setBusy] = React.useState<"apply" | "reject" | null>(null);
  const name = (id: string) => names[id] ?? id;

  const decide = async (d: "apply" | "reject") => {
    setBusy(d);
    try {
      await onDecide(d);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-label="Suggested changes to the wiki" className={cn("mt-3 rounded-lg bg-elevated p-4 font-sans", className)}>
      <h4 className="text-sm font-bold text-label">{proposal.edits.length === 1 ? "A change to the wiki" : `${proposal.edits.length} changes to the wiki`}</h4>
      <ul className="mt-1.5 divide-y divide-separator text-sm text-label-secondary">
        {proposal.edits.map((e, i) => <li key={i} className="py-1.5">{describe(e, name)}</li>)}
      </ul>
      <div className="mt-2.5 flex min-h-8 items-center gap-2">
        {proposal.status === "pending" ? (
          <>
            <Button size="sm" disabled={!!busy} onClick={() => void decide("apply")}>{busy === "apply" ? "Changing it" : proposal.edits.length === 1 ? "Make the change" : "Make the changes"}</Button>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void decide("reject")}>Leave it</Button>
          </>
        ) : proposal.status === "applied" ? (
          <p role="status" className="flex items-center gap-1.5 text-sm text-success"><Check className="size-4" />Done, the wiki is changed</p>
        ) : (
          <p role="status" className="text-sm text-label-secondary">Left as it was</p>
        )}
      </div>
    </section>
  );
}
