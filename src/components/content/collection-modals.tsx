"use client";

/** The collection editor (picked by hand, or filled by rules) and the delete confirmation. */

import * as React from "react";
import { Loader2, Plus, X } from "@/components/icons";
import {
  matchesCollection, MAX_RULES, normalizeRules, RULE_FIELD_ORDER, RULE_FIELDS, ruleNeedsValue, ruleOpLabel,
  type Collection, type CollectionRule, type RuleField, type RuleMatch, type RuleOp,
} from "@shared/library/collections";
import { GENRE_TAXONOMY } from "@shared/library/types";
import { GlassModal } from "@/components/ui/glass-modal";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MenuSelect } from "@/components/ui/menu-select";
import { NumberStepper } from "@/components/ui/number-stepper";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { StarRating } from "@/components/ui/star-rating";
import { fieldChoices, fieldLabel } from "@/lib/library/describe-rules";
import type { CollectionEditorTarget, Shelves } from "@/lib/library/useShelves";

type DraftRule = CollectionRule & { key: number };

const FIELD_OPTIONS = RULE_FIELD_ORDER.map((f) => ({ value: f, label: fieldLabel(f) }));

/** Starting value when a field (or an operator that needs one) is chosen. */
function defaultValue(field: RuleField): CollectionRule["value"] {
  const spec = RULE_FIELDS[field];
  switch (spec.input) {
    case "stars": return 4;
    case "percent": return 50;
    case "days": return 30;
    case "choice": return spec.choices![0].value;
    default: return undefined;
  }
}

const ruleFor = (field: RuleField): CollectionRule => ({ field, op: RULE_FIELDS[field].ops[0], value: defaultValue(field) });

function RuleRow({
  rule,
  genres,
  authors,
  onChange,
  onRemove,
}: {
  rule: DraftRule;
  genres: readonly string[];
  authors: readonly string[];
  onChange: (rule: CollectionRule) => void;
  onRemove?: () => void;
}) {
  const spec = RULE_FIELDS[rule.field];
  const listId = React.useId();
  const setValue = (value: CollectionRule["value"]) => onChange({ ...rule, value });
  return (
    <li className="flex min-h-12 items-center gap-2 py-2">
      <MenuSelect label="Field" value={rule.field} options={FIELD_OPTIONS} onValueChange={(f) => onChange(ruleFor(f))} className="w-34" />
      <MenuSelect
        label="Condition"
        value={rule.op}
        options={spec.ops.map((op) => ({ value: op, label: ruleOpLabel(op) }))}
        onValueChange={(op: RuleOp) => onChange({ ...rule, op, value: ruleNeedsValue(op) ? rule.value ?? defaultValue(rule.field) : undefined })}
        className="w-32"
      />
      <div className="flex min-w-0 flex-1 items-center gap-2">
        {!ruleNeedsValue(rule.op) ? null : spec.input === "genre" ? (
          <MenuSelect
            label="Kind"
            value={rule.value as string | undefined}
            options={genres.map((g) => ({ value: g, label: g }))}
            onValueChange={setValue}
            placeholder="Choose a kind"
            className="w-full"
          />
        ) : spec.input === "choice" ? (
          <MenuSelect label={spec.label} value={rule.value as string} options={fieldChoices(rule.field)} onValueChange={setValue} className="w-full" />
        ) : spec.input === "stars" ? (
          <StarRating value={Number(rule.value)} clearable={false} onValueChange={(v) => setValue(v ?? 0.5)} />
        ) : spec.input === "percent" ? (
          <NumberStepper label="Percent" value={Number(rule.value)} min={0} max={100} step={5} format={(v) => `${v}%`} onValueChange={setValue} />
        ) : spec.input === "days" ? (
          <>
            <Input
              type="number"
              min={1}
              aria-label="Number of days"
              value={rule.value === undefined ? "" : String(rule.value)}
              onChange={(e) => setValue(e.target.value === "" ? undefined : Number(e.target.value))}
              className="w-20 tabular-nums"
            />
            <span className="text-sm text-label-secondary">days</span>
          </>
        ) : (
          <>
            <Input
              aria-label={spec.label}
              value={(rule.value as string | undefined) ?? ""}
              onChange={(e) => setValue(e.target.value)}
              placeholder={spec.label}
              spellCheck={false}
              list={rule.field === "author" ? listId : undefined}
            />
            {rule.field === "author" && (
              <datalist id={listId}>{authors.map((a) => <option key={a} value={a} />)}</datalist>
            )}
          </>
        )}
      </div>
      <Button type="button" variant="ghost" size="icon-xs" aria-label="Remove rule" onClick={onRemove} disabled={!onRemove}>
        <X />
      </Button>
    </li>
  );
}

function CollectionForm({
  target,
  shelves,
  onSaved,
}: {
  target: CollectionEditorTarget;
  shelves: Shelves;
  onSaved?: (c: Collection, created: boolean) => void;
}) {
  const existing = target.collection;
  const [name, setName] = React.useState(existing?.name ?? "");
  const [kind, setKind] = React.useState<Collection["kind"]>(existing?.kind ?? target.kind ?? "manual");
  const [match, setMatch] = React.useState<RuleMatch>(existing?.match ?? "all");
  const nextKey = React.useRef(existing?.rules.length || 1);
  const [rules, setRules] = React.useState<DraftRule[]>(() =>
    (existing?.rules.length ? existing.rules : [ruleFor("genre")]).map((r, key) => ({ ...r, key })),
  );
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [now] = React.useState(() => Date.now());

  // A menu that opened this sheet hands focus back to the page as it finishes closing (150ms).
  const nameRef = React.useRef<HTMLInputElement>(null);
  React.useEffect(() => {
    const t = setTimeout(() => {
      if (!nameRef.current?.form?.contains(document.activeElement)) nameRef.current?.focus();
    }, 220);
    return () => clearTimeout(t);
  }, []);

  const { genres, authors } = React.useMemo(() => {
    const g = new Map<string, string>();
    const a = new Set<string>();
    for (const b of shelves.facts) {
      for (const x of b.genres) g.set(x.toLowerCase(), x);
      if (b.author && b.author !== "Unknown") a.add(b.author);
    }
    for (const x of GENRE_TAXONOMY) if (!g.has(x.toLowerCase())) g.set(x.toLowerCase(), x);
    const sorted = (list: Iterable<string>) => [...list].sort((x, y) => x.localeCompare(y));
    return { genres: sorted(g.values()), authors: sorted(a) };
  }, [shelves.facts]);

  const usable = React.useMemo(() => normalizeRules(rules), [rules]);
  const count = React.useMemo(
    () => shelves.facts.filter((b) => matchesCollection(b, match, usable, now)).length,
    [shelves.facts, match, usable, now],
  );
  const ready = !!name.trim() && (kind === "manual" || usable.length > 0);
  const adding = !existing && kind === "manual" ? target.addPaths?.length ?? 0 : 0;

  const save = async () => {
    if (!ready || busy) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await shelves.saveCollection(
        { ...(existing ? { id: existing.id } : {}), name, kind, match, rules: usable },
        target.addPaths,
      );
      shelves.closeEditor();
      onSaved?.(saved, !existing);
    } catch (e) {
      // Electron wraps handler errors: "Error invoking remote method '…': Error: message".
      setError((e instanceof Error ? e.message : String(e)).replace(/^Error invoking remote method '[^']*': (?:Error: )?/, ""));
      setBusy(false);
    }
  };

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <GlassModal.Body className="flex flex-col gap-4 pt-1">
        <Input ref={nameRef} autoFocus aria-label="Collection name" placeholder="Collection name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />

        {!existing && !target.addPaths && (
          <SegmentedControl
            fill
            aria-label="Kind of collection"
            value={kind}
            onValueChange={setKind}
            options={[{ value: "manual", label: "Pick books myself" }, { value: "smart", label: "Fill by rules" }]}
          />
        )}

        {kind === "manual" ? (
          !existing && (
            <p className="text-sm text-label-secondary">
              {adding > 0
                ? `${adding === 1 ? "The book" : `${adding} books`} you chose will be added.`
                : "Add books afterwards: right-click one and choose Collections."}
            </p>
          )
        ) : (
          <div>
            <div className="mb-2 flex items-center gap-2 text-sm text-label-secondary">
              Books that match
              <MenuSelect
                label="Match"
                value={match}
                options={[{ value: "all", label: "all rules" }, { value: "any", label: "any rule" }]}
                onValueChange={setMatch}
              />
            </div>
            <ul className="[&>li+li]:border-t [&>li+li]:border-separator">
              {rules.map((r) => (
                <RuleRow
                  key={r.key}
                  rule={r}
                  genres={genres}
                  authors={authors}
                  onChange={(next) => setRules((list) => list.map((x) => (x.key === r.key ? { ...next, key: r.key } : x)))}
                  onRemove={rules.length > 1 ? () => setRules((list) => list.filter((x) => x.key !== r.key)) : undefined}
                />
              ))}
            </ul>
            <div className="mt-2 flex items-center justify-between">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={rules.length >= MAX_RULES}
                onClick={(e) => {
                  const button = e.currentTarget;
                  setRules((list) => [...list, { ...ruleFor("rating"), key: nextKey.current++ }]);
                  // The sheet keeps its height, so the list scrolls: keep the new rule and this button in view.
                  requestAnimationFrame(() => button.scrollIntoView({ block: "end" }));
                }}
              >
                <Plus />
                Add a rule
              </Button>
              <span role="status" className="pr-2 text-xs text-label-secondary tabular-nums">
                {usable.length === 0 ? "Finish a rule to see matches" : `${count} ${count === 1 ? "book matches" : "books match"} now`}
              </span>
            </div>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      </GlassModal.Body>
      <GlassModal.Footer>
        <Button type="button" variant="secondary" size="sm" onClick={shelves.closeEditor}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!ready || busy}>
          {busy && <Loader2 className="animate-spin" />}
          {existing ? "Save" : "Create"}
        </Button>
      </GlassModal.Footer>
    </form>
  );
}

export function CollectionModals({
  shelves,
  onSaved,
  onDeleted,
}: {
  shelves: Shelves;
  onSaved?: (c: Collection, created: boolean) => void;
  onDeleted?: (id: number) => void;
}) {
  const { editor, deleting } = shelves;
  // Keep the last target through the exit animation; `turn` remounts the form for each opening.
  const [shown, setShown] = React.useState<{ editor: CollectionEditorTarget; turn: number } | null>(null);
  if (editor && shown?.editor !== editor) setShown({ editor, turn: (shown?.turn ?? 0) + 1 });
  const [lastDeleting, setLastDeleting] = React.useState<Collection | null>(null);
  if (deleting && lastDeleting !== deleting) setLastDeleting(deleting);

  const smart = shown?.editor.collection?.kind === "smart";
  return (
    <>
      <GlassModal
        open={editor !== null}
        onClose={shelves.closeEditor}
        width={600}
        height={shown?.editor.collection && !smart ? "fit" : 460}
        title={shown?.editor.collection ? (smart ? "Edit rules" : "Rename collection") : "New collection"}
      >
        {shown && <CollectionForm key={shown.turn} target={shown.editor} shelves={shelves} onSaved={onSaved} />}
      </GlassModal>

      <GlassModal
        open={deleting !== null}
        onClose={() => shelves.askDelete(null)}
        title={`Delete ${lastDeleting?.name ?? "the collection"}?`}
        width={440}
        height="fit"
        hideClose
      >
        <GlassModal.Body><p className="text-base text-label-secondary">Only the collection goes. Its books stay in your library.</p></GlassModal.Body>
        <GlassModal.Footer>
          <Button variant="secondary" size="sm" onClick={() => shelves.askDelete(null)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            size="sm"
            autoFocus
            onClick={() => {
              if (!deleting) return;
              const { id } = deleting;
              shelves.askDelete(null);
              void shelves.removeCollection(id).then(() => onDeleted?.(id)).catch((e) => console.error("[collections] could not delete", e));
            }}
          >
            Delete
          </Button>
        </GlassModal.Footer>
      </GlassModal>
    </>
  );
}
