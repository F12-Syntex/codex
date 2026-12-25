"use client";

/** The form to add an entry or correct what the wiki says about one. */

import * as React from "react";
import type { EntitySnapshot, WikiEdit, WikiEntryType } from "@shared/knowledge/types";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { Input } from "@/components/ui/input";
import { MenuSelect } from "@/components/ui/menu-select";
import { KIND_ORDER, KINDS } from "./kinds";
import { useWiki } from "./wiki-context";

const KIND_OPTIONS = KIND_ORDER.map((k) => ({ value: k, label: KINDS[k].one }));
const WEIGHT_OPTIONS = [
  { value: "5", label: "Central to the story" },
  { value: "4", label: "Major" },
  { value: "3", label: "Important" },
  { value: "2", label: "Minor" },
  { value: "1", label: "Passing" },
];

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-label">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-label-secondary">{hint}</span>}
    </label>
  );
}

const namesOf = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);

function Form({ entry, onClose }: { entry: EntitySnapshot | null; onClose: () => void }) {
  const { apply, frontier, snap, openEntry } = useWiki();
  const [name, setName] = React.useState(entry?.name ?? "");
  const [type, setType] = React.useState<WikiEntryType>(entry?.type ?? "character");
  const [description, setDescription] = React.useState(entry?.shortDescription ?? "");
  const [status, setStatus] = React.useState(entry?.status ?? "active");
  const [weight, setWeight] = React.useState(String(entry?.significance ?? 3));
  const [aliases, setAliases] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  /** A change holds from the chapter reached on; earlier chapters keep what was known then. */
  const now = Math.max(0, frontier?.mode === "off" ? Math.max(0, ...(snap?.processedChapters ?? [])) : frontier?.chapterIndex ?? 0);

  const save = async () => {
    const title = name.trim();
    if (!title) return;
    const added = namesOf(aliases);
    let edits: WikiEdit[];
    if (entry) {
      const fields = {
        ...(title !== entry.name ? { name: title } : {}),
        ...(type !== entry.type ? { type } : {}),
        ...(description.trim() !== entry.shortDescription ? { shortDescription: description.trim() } : {}),
        ...(status.trim() !== entry.status ? { status: status.trim() } : {}),
        ...(Number(weight) !== entry.significance ? { significance: Number(weight) } : {}),
      };
      // An entry met only this chapter can't be changed as of an earlier one.
      const asOfChapter = Math.max(now, entry.firstAppearance);
      edits = [
        ...(Object.keys(fields).length ? [{ op: "update" as const, id: entry.id, fields, asOfChapter }] : []),
        ...(added.length ? [{ op: "alias" as const, id: entry.id, aliases: added, asOfChapter }] : []),
      ];
      if (edits.length === 0) return onClose();
    } else {
      edits = [{ op: "create", entry: { name: title, type, shortDescription: description.trim(), firstAppearance: now, ...(added.length ? { aliases: added } : {}) } }];
    }
    setBusy(true);
    const ok = await apply(edits, entry ? `Changed ${title}` : `Added ${title}`);
    setBusy(false);
    if (ok) onClose();
    if (ok && entry) openEntry(entry.id);
  };

  return (
    <form className="contents" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <GlassModal.Body className="flex flex-col gap-4">
        <Field label="Name"><Input value={name} onChange={(e) => setName(e.target.value)} autoFocus required /></Field>
        <Field label="Who or what it is">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className="block w-full resize-y rounded-md bg-fill-secondary px-3 py-2 text-sm text-label outline-none transition-colors duration-150 hover:bg-fill focus-visible:shadow-[0_0_0_2px_var(--accent-brand)]"
          />
        </Field>
        <div className="flex flex-wrap gap-x-6 gap-y-4">
          <div>
            <p className="mb-1.5 text-sm font-semibold text-label">Kind</p>
            <MenuSelect label="Kind" value={type} onValueChange={setType} options={KIND_OPTIONS} />
          </div>
          {entry && (
            <div>
              <p className="mb-1.5 text-sm font-semibold text-label">Importance</p>
              <MenuSelect label="Importance" value={weight} onValueChange={setWeight} options={WEIGHT_OPTIONS} />
            </div>
          )}
        </div>
        {entry && <Field label="State" hint="For example active, missing or dead."><Input value={status} onChange={(e) => setStatus(e.target.value)} /></Field>}
        <Field
          label={entry ? "Add other names" : "Other names"}
          hint={entry?.aliases.length ? `Already known as ${entry.aliases.slice(0, 6).join(", ")}. Separate names with commas.` : "Separate names with commas."}
        >
          <Input value={aliases} onChange={(e) => setAliases(e.target.value)} />
        </Field>
      </GlassModal.Body>
      <GlassModal.Footer>
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
        <Button type="submit" disabled={busy || !name.trim()}>{entry ? "Save" : "Add"}</Button>
      </GlassModal.Footer>
    </form>
  );
}

export function EntryEditor({ open, entry, onClose }: { open: boolean; entry: EntitySnapshot | null; onClose: () => void }) {
  return (
    <GlassModal open={open} onClose={onClose} title={entry ? `Edit ${entry.name}` : "Add an entry"} width={520} height={680}>
      {open && <Form key={entry?.id ?? "new"} entry={entry} onClose={onClose} />}
    </GlassModal>
  );
}
