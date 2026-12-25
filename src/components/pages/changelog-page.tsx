"use client";

/** What's new: every version of Codex, read from its public history. */

import * as React from "react";
import { isOlder, loadHistory, type ChangeKind, type Version } from "@/components/changelog/history";
import { NotesText } from "@/components/changelog/notes-text";
import { REDESIGN } from "@/components/changelog/redesign-notes";
import { UpdateNotice } from "@/components/changelog/update-notice";
import { VersionChanges, VersionEntry } from "@/components/changelog/version-entry";
import { Page, PageHeader } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { APP_VERSION } from "@/lib/version";

type Filter = "all" | Exclude<ChangeKind, "chore">;
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "Everything" },
  { value: "feature", label: "New" },
  { value: "improvement", label: "Improved" },
  { value: "fix", label: "Fixed" },
];
/** Versions shown before asking for more: the history is years long. */
const STEP = 20;

export function ChangelogPage() {
  const [history, setHistory] = React.useState<{ versions: Version[]; newest: string | null } | "failed" | null>(null);
  const [filter, setFilter] = React.useState<Filter>("all");
  const [count, setCount] = React.useState(STEP);

  const load = React.useCallback(() => { loadHistory().then(setHistory, () => setHistory("failed")); }, []);
  React.useEffect(load, [load]);

  const loaded = history !== "failed" ? history : null;
  const versions = (loaded?.versions ?? [])
    .map((v) => (filter === "all" ? v : { ...v, changes: v.changes.filter((c) => c.kind === filter) }))
    .filter((v) => v.changes.length > 0);
  const own = history !== null && filter === "all" && !loaded?.versions.some((v) => v.number === REDESIGN.number);

  return (
    <Page className="@container">
      <PageHeader title="What's new" note={`You have Codex ${APP_VERSION}.`}>
        {loaded && <SegmentedControl<Filter> aria-label="Show" value={filter} onValueChange={(f) => { setFilter(f); setCount(STEP); }} options={FILTERS} />}
      </PageHeader>
      {loaded?.newest && isOlder(APP_VERSION, loaded.newest) && <UpdateNotice newest={loaded.newest} />}
      <ol className="max-w-4xl">
        {own && <VersionEntry version={{ number: REDESIGN.number, date: "" }} note={REDESIGN.number === APP_VERSION ? "this version" : undefined}><NotesText text={REDESIGN.notes} /></VersionEntry>}
        {versions.slice(0, count).map((v) => (
          <VersionEntry key={v.id} version={v} note={v.number === APP_VERSION ? "this version" : undefined}>
            <VersionChanges version={v} filtered={filter !== "all"} />
          </VersionEntry>
        ))}
      </ol>
      {!history && <p role="status" className="border-t border-separator py-6 text-base text-label-secondary">Loading earlier versions</p>}
      {history === "failed" && (
        <div role="alert" className="flex max-w-4xl items-center justify-between gap-6 border-t border-separator py-6">
          <p className="text-base text-label-secondary">Couldn&apos;t load the earlier versions. Check your connection.</p>
          <Button variant="secondary" onClick={() => { setHistory(null); load(); }}>Try again</Button>
        </div>
      )}
      {loaded && versions.length === 0 && !own && <p className="text-base text-label-secondary">Nothing to show here.</p>}
      {versions.length > count && <Button variant="secondary" onClick={() => setCount(count + STEP)}>Show earlier versions</Button>}
    </Page>
  );
}
