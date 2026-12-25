"use client";

/** What is switched on for this book, and how each tool did on the chapter being read. */

import { MoreHorizontal } from "@/components/icons";
import type { ChapterKind, KindState } from "@shared/ai/types";
import { READING_MODES, readingModeInfo } from "@shared/pipeline/reading-modes";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { MenuSelect } from "@/components/ui/menu-select";
import { NoKey } from "@/components/companion/kit";
import { useBookAIPrefs, useChapterArtifacts } from "@/lib/ai/chapters";
import { useAIHealth } from "@/lib/ai/useAISettings";
import type { FormattingPanelProps } from "./FormattingPanel";
import { KIND_META, STATE_NOTE, kindOn, kindPatch } from "./kind-meta";
import { PanelRows, PanelSection, SwitchLine } from "./rows";

const TOOLS = ["knowledge", "format", "title", "comments"] as const;
const MODE_OPTIONS = READING_MODES.map((m) => ({ value: m.id, label: m.label }));

type Props = Pick<FormattingPanelProps,
  | "filePath" | "chapterIndex" | "readingMode" | "onReadingModeChange" | "rewriteState" | "rewriteError" | "onRetryRewrite"
  | "showingOriginal" | "onShowOriginalChange" | "gameElements" | "onGameElementsChange">;

export function ChapterTools({
  filePath, chapterIndex, readingMode, onReadingModeChange, rewriteState, rewriteError, onRetryRewrite, showingOriginal, onShowOriginalChange,
  gameElements, onGameElementsChange,
}: Props) {
  const { hasKey } = useAIHealth();
  const { prefs, setPrefs } = useBookAIPrefs(filePath);
  const { status, retry, clear } = useChapterArtifacts(filePath, chapterIndex);
  const noKey = hasKey === false;

  const noteFor = (kind: ChapterKind): { note: string; tone?: "danger" | "warning" } => {
    if (!prefs || !kindOn(prefs, kind)) return { note: KIND_META[kind].description };
    const state = status?.kinds[kind];
    if (!state) return { note: KIND_META[kind].description };
    const error = status?.errors?.[kind];
    if (state === "error" && error) return error.retryable ? { note: "Trying again soon", tone: "warning" } : { note: error.message || STATE_NOTE.error, tone: "danger" };
    return { note: STATE_NOTE[state], tone: state === "stale" ? "warning" : state === "error" ? "danger" : undefined };
  };

  const menuFor = (kind: ChapterKind) => prefs && kindOn(prefs, kind) && !noKey && (
    <ToolMenu kind={kind} state={status?.kinds[kind]} onRedo={() => void retry(kind)} onClear={() => void clear(kind)} />
  );

  const mode = readingModeInfo(readingMode);
  const modeNote = readingMode === "off" ? null
    : rewriteState === "error" ? rewriteError?.message || "This chapter couldn’t be reworded."
    : rewriteState === "ready" ? "Done for this chapter."
    : rewriteState === "skipped" ? "Nothing to reword in this chapter."
    : "Rewording this chapter. You can keep reading the original.";

  return (
    <>
      <PanelSection title="Wording">
        <div className="flex items-center gap-1 pt-1.5">
          <MenuSelect label="Wording" value={readingMode} onValueChange={onReadingModeChange} options={MODE_OPTIONS} className="flex-1" />
          {menuFor("rewrite")}
        </div>
        <p className="mt-2 text-xs text-label-secondary">{mode.description}.{readingMode !== "off" && " The book itself never changes."}</p>
        {modeNote && !noKey && (
          <div role="status" className="mt-2 flex items-center justify-between gap-3">
            <p className={rewriteState === "error" ? "text-xs text-danger" : "text-xs text-label-secondary"}>{modeNote}</p>
            {rewriteState === "error" && <Button size="xs" variant="secondary" onClick={onRetryRewrite}>Try again</Button>}
          </div>
        )}
        {readingMode !== "off" && (
          <SwitchLine label={<>Show the original <Kbd className="ml-1.5">O</Kbd></>} name="Show the original" checked={showingOriginal} onCheckedChange={onShowOriginalChange} />
        )}
      </PanelSection>

      <PanelSection title="This chapter">
        {noKey && <NoKey className="my-2" onReady={() => undefined} />}
        <PanelRows>
          <SwitchLine label="Game elements" note="Stat screens and quests as cards. No AI needed" checked={gameElements} onCheckedChange={onGameElementsChange} />
          {TOOLS.map((k) => (
            <SwitchLine key={k} label={KIND_META[k].label} {...noteFor(k)} checked={!!prefs && kindOn(prefs, k)} disabled={!prefs || (noKey && !kindOn(prefs, k))} onCheckedChange={(on) => void setPrefs(kindPatch(k, on))}>
              {menuFor(k)}
            </SwitchLine>
          ))}
          <SwitchLine label="Chapter heat" note="Scores how big each chapter was once you finish it" checked={!!prefs?.heat} disabled={!prefs} onCheckedChange={(on) => void setPrefs({ heat: on })} />
          <SwitchLine label="Prepare ahead" note="Works on the next chapter while you read this one" checked={!!prefs?.prefetchNext} disabled={!prefs} onCheckedChange={(on) => void setPrefs({ prefetchNext: on })} />
        </PanelRows>
      </PanelSection>
    </>
  );
}

export function SceneTools({ sceneCompanion, onSceneCompanionChange, sceneAmbience, onSceneAmbienceChange }: Pick<FormattingPanelProps,
  "sceneCompanion" | "onSceneCompanionChange" | "sceneAmbience" | "onSceneAmbienceChange">) {
  return (
    <PanelSection title="The scene">
      <PanelRows>
        <SwitchLine label="Who is on the page" note="Help lists the people, places and questions of the page" checked={sceneCompanion} onCheckedChange={onSceneCompanionChange} />
        <SwitchLine label="Colour for the mood" note="A thin line at the page edge in battles, grief or wonder" checked={sceneAmbience} onCheckedChange={onSceneAmbienceChange} />
      </PanelRows>
    </PanelSection>
  );
}

function ToolMenu({ kind, state, onRedo, onClear }: { kind: ChapterKind; state?: KindState; onRedo: () => void; onClear: () => void }) {
  if (!state || state === "queued" || state === "running" || state === "off") return null;
  const label = KIND_META[kind].label;
  const hasData = state === "ready" || state === "stale" || (kind === "knowledge" && state === "error");
  if (state === "skipped") return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="icon-xs" variant="ghost" aria-label={`${label}: this chapter`}><MoreHorizontal /></Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={onRedo}>{hasData ? "Do this chapter again" : "Do this chapter now"}</DropdownMenuItem>
        {hasData && <DropdownMenuItem variant="destructive" onClick={onClear}>Clear for this chapter</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
