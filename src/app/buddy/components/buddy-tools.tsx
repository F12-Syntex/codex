"use client";

/** What Buddy can do besides answering: each opens its own dialog over the conversation. */

import * as React from "react";
import type { QuizOverview, SeriesPosition } from "@shared/assistant/types";
import type { ParaRef } from "@shared/pipeline/types";
import { useReaderSettings } from "@/app/reader/hooks/useReaderSettings";
import { RecapSheet } from "@/app/reader/components/RecapSheet";
import { VocabularyDeck, type Conversation } from "@/components/assistant";
import { CheckInModal } from "@/components/companion/CheckInModal";
import { DigestModal } from "@/components/companion/DigestModal";
import { SeriesCatchupModal } from "@/components/companion/SeriesCatchupModal";
import { SimplifyModal } from "@/components/companion/SimplifyModal";
import { StoryModal } from "@/components/companion/StoryModal";
import { BookOpenText, Cards, Highlighter, History, Library, ListChecks, Type, User, type Icon } from "@/components/icons";
import { useLibrary } from "@/components/shell/library-context";
import { hasRpc } from "@/lib/ai/rpc";
import { companion } from "@/lib/assistant/bridge";
import { useVocabDeck } from "@/lib/assistant/useVocab";
import type { MockItem } from "@/lib/mock-data";
import { navigate } from "@/lib/shell/nav";
import { plural } from "@/lib/stats/format";
import { CharacterPicker } from "./character-picker";
import type { Place } from "./usePlace";

type Tool = "recap" | "checkIn" | "review" | "simplify" | "character" | "story" | "digest" | "series" | "words";

/** A dialog stays mounted while it closes, then goes, so its job stops and reopening starts fresh. */
function useTool() {
  const [state, setState] = React.useState<{ tool: Tool; open: boolean; run: number } | null>(null);
  const closing = !!state && !state.open;
  React.useEffect(() => {
    if (!closing) return;
    const id = setTimeout(() => setState(null), 260);
    return () => clearTimeout(id);
  }, [closing]);
  const runs = React.useRef(0);
  return {
    tool: state?.tool ?? null,
    open: state?.open ?? false,
    run: state?.run ?? 0,
    start: (tool: Tool) => { runs.current += 1; setState({ tool, open: true, run: runs.current }); },
    close: () => setState((s) => s && { ...s, open: false }),
  };
}

function ToolRow({ icon: Glyph, title, note, disabled, onClick }: { icon: Icon; title: string; note: string; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="focus-ring flex min-h-12 w-full items-center gap-3 rounded-md px-2 py-1 text-left transition-colors duration-150 hover:bg-fill-secondary disabled:pointer-events-none"
    >
      <Glyph className="size-5 shrink-0 text-label-secondary" />
      <span className="min-w-0 flex-1">
        <span className={disabled ? "block truncate text-headline text-label-secondary" : "block truncate text-headline text-label"}>{title}</span>
        <span className="block truncate text-xs text-label-secondary" title={note}>{note}</span>
      </span>
    </button>
  );
}

export function BuddyTools({ item, place, chat }: { item: MockItem; place: Place; chat: Conversation }) {
  const { read } = useLibrary();
  const { settings } = useReaderSettings();
  const { filePath, title } = item;
  const t = useTool();
  const [person, setPerson] = React.useState<{ id: string; name: string } | null>(null);
  const [quiz, setQuiz] = React.useState<QuizOverview | null>(null);
  const [series, setSeries] = React.useState<SeriesPosition | null>(null);
  const deck = useVocabDeck(filePath);

  const loadQuiz = React.useCallback(() => {
    if (hasRpc()) companion.quizOverview(filePath).then(setQuiz, () => undefined);
  }, [filePath]);
  React.useEffect(() => {
    if (!hasRpc()) return;
    let alive = true;
    loadQuiz();
    companion.findSeries(filePath).then((s) => alive && setSeries(s), () => undefined);
    return () => { alive = false; };
  }, [filePath, loadQuiz]);

  const reveal = (ref: ParaRef) => { t.close(); read(item, { reveal: ref }); };
  const { passage, finished } = place;
  const last = quiz && Object.values(quiz.results).find((r) => r.chapterIndex === finished);
  const common = { open: t.open, onClose: t.close, filePath, bookTitle: title };

  return (
    <>
      <ToolRow icon={History} title="Recap" note="The story so far" onClick={() => t.start("recap")} />
      <ToolRow
        icon={BookOpenText} title="Explain this page" disabled={!passage || chat.busy}
        note={passage ? `What is going on in ${place.upTo ?? "this passage"}` : "Ready once you have read a page"}
        onClick={() => passage && chat.ask("Explain this page", { selection: passage }, "explain")}
      />
      <ToolRow
        icon={ListChecks} title="Check-in" disabled={finished < 0}
        note={finished < 0 ? "Ready when you finish a chapter" : last ? `Last time ${last.score} of ${last.total} right` : `Questions on ${place.chapterName(finished).replace(/^Chapter (?=\d)/, "chapter ")}`}
        onClick={() => t.start("checkIn")}
      />
      {!!quiz?.saved && <ToolRow icon={ListChecks} title="Saved questions" note={quiz.due > 0 ? `${quiz.due} due now` : `${quiz.saved} kept, none due today`} onClick={() => t.start("review")} />}
      <ToolRow icon={Type} title="Simplify" disabled={!passage} note={passage ? "Plain words beside the original" : "Ready once you have read a page"} onClick={() => t.start("simplify")} />
      <ToolRow icon={User} title="Character story" note="One person, from the start to here" onClick={() => t.start("character")} />
      <ToolRow icon={Highlighter} title="Digest" note="Themes in what you highlighted" onClick={() => t.start("digest")} />
      <ToolRow icon={Library} title="Series catch-up" disabled={!series} note={series ? `What happened before book ${series.number}` : "For books in a series"} onClick={() => t.start("series")} />
      <ToolRow
        icon={Cards} title="Vocabulary"
        note={deck.stats.due > 0 ? `${plural(deck.stats.due, "word")} to review` : deck.stats.total > 0 ? "Practise words you saved" : "Words you save while reading"}
        onClick={() => (deck.stats.total > 0 ? t.start("words") : navigate({ view: "notebook", book: filePath, tab: "words" }))}
      />

      {t.tool === "recap" && (
        <RecapSheet
          key={t.run} {...common} chapterLabel={place.chapterName}
          speech={{ voice: settings.ttsVoice, rate: settings.ttsRate, pitch: settings.ttsPitch, volume: settings.ttsVolume }}
          onEntityClick={(entryId) => navigate({ view: "wiki", book: filePath, entryId })}
        />
      )}
      {(t.tool === "checkIn" || t.tool === "review") && (
        <CheckInModal key={t.run} {...common} chapterLabel={place.chapterName} chapterIndex={t.tool === "review" ? null : finished} onReveal={reveal} onChanged={loadQuiz} />
      )}
      {t.tool === "simplify" && passage && (
        <SimplifyModal
          key={t.run} open={t.open} onClose={t.close} bookTitle={title}
          selection={{ ref: passage.ref, text: passage.text, sentence: passage.text, rect: { x: 0, y: 0, width: 0, height: 0 }, chapterIndex: place.chapterIndex }}
        />
      )}
      {t.tool === "character" && (
        <CharacterPicker open={t.open} onClose={t.close} filePath={filePath} onPick={(p) => { setPerson(p); t.start("story"); }} />
      )}
      {t.tool === "story" && person && <StoryModal key={t.run} {...common} entity={person} chapterLabel={place.chapterName} onReveal={reveal} />}
      {t.tool === "digest" && <DigestModal key={t.run} {...common} onReveal={reveal} />}
      {t.tool === "series" && <SeriesCatchupModal key={t.run} {...common} />}
      {t.tool === "words" && <VocabularyDeck open={t.open} onClose={() => { t.close(); void deck.reload(); }} filePath={filePath} scopeLabel={title} />}
    </>
  );
}

