"use client";

/** Words to swap wherever a book uses them: on the page, read aloud and in answers. */

import * as React from "react";
import { ArrowRight, Plus, X } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ListGroup } from "@/components/ui/list-group";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { loadReplacements, saveReplacements, type WordReplacement } from "@/lib/word-replacements";

export function ReplacementsGroup() {
  const [list, setList] = React.useState<WordReplacement[] | null>(null);
  React.useEffect(() => {
    let live = true;
    loadReplacements().then((r) => { if (live) setList(r); }, () => undefined);
    return () => { live = false; };
  }, []);

  const save = (next: WordReplacement[]) => {
    setList(next);
    void saveReplacements(next);
  };
  const rows = list ?? [];
  const edit = (i: number, patch: Partial<WordReplacement>) => save(rows.map((r, at) => (at === i ? { ...r, ...patch } : r)));

  return (
    <ListGroup title="Replace words" footer="Changes how a word reads in every book, never the file. Capitals are kept.">
      {rows.map((r, i) => (
        <div key={i} className="flex min-h-13 items-center gap-2 py-2">
          <Input value={r.from} onChange={(e) => edit(i, { from: e.target.value })} placeholder="Word in the book" aria-label="Word in the book" className="min-w-0 flex-1" />
          <ArrowRight aria-hidden className="size-4 shrink-0 text-label-secondary" />
          <Input value={r.to} onChange={(e) => edit(i, { to: e.target.value })} placeholder="What you read" aria-label="What you read" className="min-w-0 flex-1" />
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Stop replacing ${r.from || "this word"}`} onClick={() => save(rows.filter((_, at) => at !== i))}><X /></Button>
            </TooltipTrigger>
            <TooltipContent>Remove</TooltipContent>
          </Tooltip>
        </div>
      ))}
      <div className="flex min-h-13 items-center">
        <Button variant="secondary" size="sm" disabled={!list} onClick={() => save([...rows, { from: "", to: "" }])}><Plus /> Add a word</Button>
      </div>
    </ListGroup>
  );
}
