"use client";

/** Settings: how text looks on top, then reading on the left and AI on the right. */

import * as React from "react";
import { AboutGroup } from "@/components/settings/about-group";
import { AICacheGroup } from "@/components/settings/ai-cache-group";
import { ClearGroup } from "@/components/settings/clear-group";
import { IntelligencePane } from "@/components/settings/intelligence-pane";
import { ReadingGroup } from "@/components/settings/reading-group";
import { ReadingStatusGroup } from "@/components/settings/reading-status-group";
import { ReplacementsGroup } from "@/components/settings/replacements-group";
import { SavedAudioGroup } from "@/components/settings/saved-audio-group";
import { TextPreview } from "@/components/settings/text-preview";
import { VoiceGroup } from "@/components/settings/voice-group";
import { Page, PageHeader } from "@/components/shell/page";
import { ThemePanel } from "@/components/theme-panel";

/** A part of the page a link can open at: `navigate({ view: "settings", tab: "ai" })`. */
function Part({ id, children }: { id: string; children: React.ReactNode }) {
  return <div id={`settings-${id}`} className="flex scroll-mt-6 flex-col gap-9">{children}</div>;
}

export function SettingsPage({ tab }: { tab?: string }) {
  React.useEffect(() => {
    if (tab) document.getElementById(`settings-${tab}`)?.scrollIntoView({ block: "start" });
  }, [tab]);

  return (
    <Page className="@container">
      <PageHeader title="Settings" />
      <TextPreview />
      <div className="mt-7 grid items-start gap-x-12 gap-y-9 @3xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-9">
          <Part id="reading"><ReadingGroup /></Part>
          <Part id="appearance"><ThemePanel /></Part>
          <Part id="listening"><VoiceGroup /></Part>
          <Part id="library"><ReadingStatusGroup /><ReplacementsGroup /></Part>
          <Part id="about"><AboutGroup /></Part>
        </div>
        <div className="flex min-w-0 flex-col gap-9">
          <Part id="ai"><IntelligencePane /></Part>
          <Part id="data"><SavedAudioGroup /><AICacheGroup /><ClearGroup /></Part>
        </div>
      </div>
    </Page>
  );
}
