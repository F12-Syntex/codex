"use client";

/** Starting over: empty the library, the wikis or the formatted chapters. Each asks first. */

import * as React from "react";
import { useLibrary } from "@/components/shell/library-context";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { chapters, hasRpc } from "@/lib/ai/bridge";
import { plural } from "@/lib/stats/format";

/** Every section books are stored under. */
const SECTIONS = ["books", "comic"] as const;
/** Where versions before the chapter store kept formatted text. */
const OLD_FORMAT_KEYS = ["formattedChapters:", "fmtCondensedChapters:", "styleDictionary:", "formattingEnabled:"];

const allItems = async () => {
  const api = window.electronAPI;
  if (!api) throw new Error("Library unavailable");
  return (await Promise.all(SECTIONS.map((s) => api.getItems(s)))).flat();
};

const JOBS = {
  library: {
    label: "Empty the library",
    note: "Takes every book out of Codex. The files stay where they are",
    title: "Empty your library?",
    body: "Every book is taken out of Codex. The files on disk stay, but watched folders will skip them. To have a book back, add its file again.",
    action: "Empty library",
    run: async () => {
      const items = await allItems();
      for (const item of items) await window.electronAPI!.deleteItem(item.id);
      return `Took ${plural(items.length, "book")} out of your library.`;
    },
  },
  wiki: {
    label: "Clear every story wiki",
    note: "Entries, relationships, arcs and summaries of every book",
    title: "Clear every story wiki?",
    body: "All entries, relationships, arcs and summaries go, for every book, with the changes you made to them. Building them again costs AI requests. This can't be undone.",
    action: "Clear wikis",
    run: async () => {
      await window.electronAPI?.wikiClearAll();
      return "Every story wiki is cleared.";
    },
  },
  formatting: {
    label: "Clear formatted chapters",
    note: "Chapters go back to the book's own text",
    title: "Clear all formatted chapters?",
    body: "Formatted chapters and the styles learned from them go. Your books, places and notes stay. Chapters are formatted again when you open them with Formatting on.",
    action: "Clear chapters",
    run: async () => {
      for (const prefix of OLD_FORMAT_KEYS) await window.electronAPI?.clearSettingsByPrefix(prefix);
      if (hasRpc()) await Promise.all((await allItems()).map((i) => chapters.clear(i.filePath, "format").catch(() => undefined)));
      return "Formatted chapters are cleared.";
    },
  },
} as const;
type Job = keyof typeof JOBS;

export function ClearGroup() {
  const { refresh } = useLibrary();
  const [asking, setAsking] = React.useState<Job | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [status, setStatus] = React.useState<{ ok: boolean; text: string } | null>(null);

  const run = async (job: Job) => {
    setAsking(null);
    setBusy(true);
    try {
      setStatus({ ok: true, text: await JOBS[job].run() });
    } catch {
      setStatus({ ok: false, text: "That didn't finish. Some of it may be cleared already. Try again." });
    }
    // Even a clear that stopped halfway changed the library.
    if (job === "library") refresh();
    setBusy(false);
  };
  const job = asking && JOBS[asking];

  return (
    <ListGroup title="Start over" footer={status && <span role="status" className={status.ok ? undefined : "text-danger"}>{status.text}</span>}>
      {(Object.keys(JOBS) as Job[]).map((id) => (
        <ListRow key={id} label={JOBS[id].label} description={JOBS[id].note}>
          <Button size="sm" variant="secondary" disabled={busy} aria-label={JOBS[id].label} onClick={() => setAsking(id)} className="text-danger hover:text-danger">Clear</Button>
        </ListRow>
      ))}
      <GlassModal open={!!job} onClose={() => setAsking(null)} title={job?.title} width={420} height="fit">
        <GlassModal.Body><p className="text-base text-label-secondary">{job?.body}</p></GlassModal.Body>
        <GlassModal.Footer>
          <Button variant="secondary" autoFocus onClick={() => setAsking(null)}>Cancel</Button>
          <Button variant="destructive" onClick={() => asking && void run(asking)}>{job?.action}</Button>
        </GlassModal.Footer>
      </GlassModal>
    </ListGroup>
  );
}
