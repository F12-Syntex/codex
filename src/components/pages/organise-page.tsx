"use client";

/** Bringing books in and keeping them in order: import, copies, collections, ratings and backup. */

import { CollectionsTab } from "@/components/content/organise/collections-tab";
import { CopiesTab } from "@/components/content/organise/copies-tab";
import { ImportTab } from "@/components/content/organise/import-tab";
import { RatingsTab } from "@/components/content/organise/ratings-tab";
import { BackupGroup } from "@/components/settings/library-files";
import { Page, PanelTabs } from "@/components/shell/page";
import { navigate } from "@/lib/shell/nav";

const TABS = [
  { value: "import", label: "Import", View: ImportTab },
  { value: "copies", label: "Copies", View: CopiesTab },
  { value: "collections", label: "Collections", View: CollectionsTab },
  { value: "ratings", label: "Ratings", View: RatingsTab },
  { value: "backup", label: "Backup", View: BackupGroup },
] as const;

export function OrganisePage({ tab }: { tab?: string }) {
  const { value, View } = TABS.find((t) => t.value === tab) ?? TABS[0];
  return (
    <Page
      bar={
        <header className="shrink-0 pt-7">
          <h1 className="text-large-title px-8 text-label">Organise</h1>
          <PanelTabs
            label="Organise"
            className="mt-2 px-8"
            value={value as string}
            onValueChange={(v) => navigate({ view: "organise", tab: v }, { replace: true })}
            tabs={TABS.map(({ value: v, label }) => ({ value: v, label }))}
          />
        </header>
      }
    >
      <div className="max-w-215 pt-6"><View /></div>
    </Page>
  );
}
