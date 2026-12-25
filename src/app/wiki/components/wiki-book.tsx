"use client";

/** The wiki of one book: the page chosen in the index, or why there is nothing to show yet. */

import * as React from "react";
import { AssistantPanel } from "@/components/assistant";
import { Page, PageHeader, SidePanel } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { useBookAIPrefs } from "@/lib/ai/chapters";
import { onOpenAssistant, openAssistant, type OpenAssistantRequest } from "@/lib/assistant/open";
import { useLibrary } from "@/components/shell/library-context";
import { plural } from "@/lib/stats/format";
import { navigate } from "@/lib/shell/nav";
import { EntryPage } from "./entry-page";
import { GraphPage } from "./graph-page";
import { HeroStatsPage } from "./hero-stats-page";
import { Notice } from "./notice";
import { StoryPage } from "./story-page";
import { useWiki, type WikiSection } from "./wiki-context";
import { WikiIndex } from "./wiki-index";

function Nothing() {
  const { item, snap, error, gated, setShowAll } = useWiki();
  const { read } = useLibrary();
  const { prefs, setPrefs } = useBookAIPrefs(item.filePath);
  const analysed = snap?.processedChapters.length ?? 0;
  const readOn = <Button onClick={() => read(item)}>Read</Button>;
  if (!snap) return error ? <Notice title="The wiki couldn't be opened">{error}</Notice> : null;
  if (gated && analysed > 0) {
    return (
      <Notice title="Finish a chapter first" action={<>{readOn}<Button variant="secondary" onClick={() => setShowAll(true)}>Show everything</Button></>}>
        {plural(analysed, "chapter is", "chapters are")} ready, but the wiki only shows what you have read. Its characters, places and events appear as you finish chapters.
      </Notice>
    );
  }
  return prefs?.knowledge ? (
    <Notice title="Nothing written yet" action={readOn}>The wiki is on for this book. As you read, it keeps track of characters, places and events, never further than you are.</Notice>
  ) : (
    <Notice title="Keep track of this story" action={<Button onClick={() => void setPrefs({ knowledge: true })}>Turn on the story wiki</Button>}>
      As you read, Codex writes down characters, places and events, never further than you are. It uses AI, within the daily limit in Settings.
    </Notice>
  );
}

export function WikiBook({ entryId, section }: { entryId?: string; section: WikiSection }) {
  const { item, snap, frontier, chapterNo, openEntry } = useWiki();
  const [asking, setAsking] = React.useState(false);
  const [request, setRequest] = React.useState<OpenAssistantRequest | null>(null);
  const scroll = React.useRef<HTMLDivElement>(null);
  const { filePath, title } = item;

  React.useEffect(() => onOpenAssistant((req) => {
    if (req.filePath && req.filePath !== filePath) return;
    setRequest(req);
    setAsking(true);
  }), [filePath]);

  // Each entry starts at its top.
  React.useEffect(() => {
    scroll.current?.querySelector("[data-slot=scroll-area-viewport]")?.scrollTo({ top: 0 });
  }, [entryId, section]);

  const empty = !snap || snap.entries.length === 0;
  const reached = frontier && frontier.mode !== "off" && frontier.chapterIndex >= 0 ? chapterNo(frontier.chapterIndex) : null;
  const panel = asking ? (
    <SidePanel label="Ask about the story" className="w-86">
      <AssistantPanel
        host="wiki"
        filePath={filePath}
        bookTitle={title}
        {...(reached ? { frontierLabel: `chapter ${reached}` } : {})}
        request={request}
        onClose={() => setAsking(false)}
        onDetach={(threadId) => navigate({ view: "buddy", book: filePath, ...(threadId ? { threadId } : {}) })}
        onOpenEntity={openEntry}
      />
    </SidePanel>
  ) : <WikiIndex entryId={entryId} section={section} />;

  return (
    <Page panel={panel} scrollRef={scroll} className="@container">
      {empty ? (
        <><PageHeader title="Story wiki" note={title} /><Nothing /></>
      ) : entryId ? (
        <EntryPage id={entryId} onAsk={(e) => openAssistant({ entityId: e.id }, { filePath, prompt: `Who is ${e.name}, as far as I have read?`, autoSend: false })} />
      ) : section === "graph" ? <GraphPage /> : section === "hero" ? <HeroStatsPage /> : <StoryPage onAsk={() => { setRequest(null); setAsking(true); }} />}
    </Page>
  );
}
