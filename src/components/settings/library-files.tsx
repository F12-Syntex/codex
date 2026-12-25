"use client";

/** Folders Codex watches for new books, and the backup. Shown in Organise and in Settings. */

import { useEffect, useState } from "react";
import { AlertTriangle, Check, FolderOpen, Loader2, Plus, X } from "@/components/icons";
import type { BackupPreview, RestoreMode, WatchState } from "@shared/library/files";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { hasRpc } from "@/lib/ai/rpc";
import { describeImport, errorText, formatBytes, libraryFiles, onLibraryEvent, plural } from "@/lib/library/files";
import { cn } from "@/lib/utils";

type Status = { ok: boolean; text: string } | null;

function StatusLine({ status, fallback }: { status: Status; fallback: string }) {
  if (!status) return <>{fallback}</>;
  const Icon = status.ok ? Check : X;
  return (
    <span role="status" className={cn("inline-flex items-center gap-1.5", status.ok ? "text-success" : "text-danger")}>
      <Icon className="size-3.5 shrink-0" />
      {status.text}
    </span>
  );
}

export function WatchedFoldersGroup() {
  const [state, setState] = useState<WatchState>({ enabled: false, folders: [] });
  const [busy, setBusy] = useState<"add" | "scan" | null>(null);
  const [status, setStatus] = useState<Status>(null);

  useEffect(() => {
    if (hasRpc()) libraryFiles.watch.get().then(setState).catch(() => {});
  }, []);

  const run = async (kind: "add" | "scan" | null, job: () => Promise<void>) => {
    setBusy(kind);
    setStatus(null);
    try {
      await job();
    } catch (e) {
      setStatus({ ok: false, text: errorText(e) });
    } finally {
      setBusy(null);
    }
  };
  const add = () => run("add", async () => {
    const r = await libraryFiles.watch.add();
    setState(r.state);
    if (r.result) setStatus(describeImport(r.result));
  });
  const scan = () => run("scan", async () => setStatus(describeImport(await libraryFiles.watch.scan())));

  return (
    <>
      <ListGroup
        title="Folders to watch"
        footer="Books you removed stay removed, even if their file is still in the folder."
      >
        {state.folders.map((f) => (
          <ListRow
            key={f.path}
            icon={<FolderOpen />}
            label={f.path.split(/[\\/]/).filter(Boolean).pop() ?? f.path}
            description={
              <>
                <span className="block truncate" title={f.path}>{f.path}</span>
                {!f.available && <span className="block text-warning">Can’t be reached right now. Codex keeps trying.</span>}
              </>
            }
          >
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => run(null, async () => setState(await libraryFiles.watch.remove(f.path)))}
              aria-label={`Stop watching ${f.path}`}
              title="Stop watching"
            >
              <X />
            </Button>
          </ListRow>
        ))}
        <ListRow
          onClick={busy ? undefined : add}
          label={
            <span className="inline-flex items-center gap-2 font-semibold text-brand">
              {busy === "add" ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              {busy === "add" ? "Adding books" : "Add a folder…"}
            </span>
          }
        />
        {state.folders.length > 0 && (
          <>
            <ListRow label="Add new books by themselves" description="As soon as a file appears in one of these folders">
              <Switch
                checked={state.enabled}
                aria-label="Add new books by themselves"
                onCheckedChange={(on) => run(null, async () => setState(await libraryFiles.watch.enable(on)))}
              />
            </ListRow>
            <ListRow label="Look for new books" description={<StatusLine status={status} fallback="Go through every folder now" />}>
              <Button size="sm" variant="secondary" onClick={scan} disabled={busy !== null} >
                {busy === "scan" && <Loader2 className="animate-spin" />}
                {busy === "scan" ? "Looking" : "Look now"}
              </Button>
            </ListRow>
          </>
        )}
      </ListGroup>
      {state.folders.length === 0 && status && (
        <p className="mt-2 text-xs"><StatusLine status={status} fallback="" /></p>
      )}
    </>
  );
}

const MODE_COPY: Record<RestoreMode, string> = {
  merge: "Adds what is missing. Everything already in your library stays exactly as it is.",
  replace: "Your library becomes the one in this backup. Codex restarts, and keeps your current library as a safety copy.",
};

const LAST_KEY = "lastBackup";
interface LastBackup { at: number; items: number; size: number }

function agoLabel(at: number): string {
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(Date.now()) - midnight(at)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return days < 30 ? `${days} days ago` : `on ${new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`;
}

export function BackupGroup() {
  const [includeBooks, setIncludeBooks] = useState(true);
  const [busy, setBusy] = useState<"create" | "pick" | "restore" | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<RestoreMode>("merge");
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState<LastBackup | null>(null);

  useEffect(() => {
    void window.electronAPI?.getSetting(LAST_KEY).then((raw) => {
      try {
        if (raw) setLast(JSON.parse(raw) as LastBackup);
      } catch { /* unreadable: as if there was none */ }
    });
  }, []);
  useEffect(() => onLibraryEvent((e) => {
    if (e.type === "backup") setPercent(Math.round((e.done / Math.max(1, e.total)) * 100));
  }), []);

  const run = async (kind: "create" | "pick" | "restore", fail: (t: string) => void, job: () => Promise<void>) => {
    setBusy(kind);
    setPercent(null);
    try {
      await job();
    } catch (e) {
      fail(errorText(e));
    } finally {
      setBusy(null);
      setPercent(null);
    }
  };
  const failStatus = (text: string) => setStatus({ ok: false, text });

  const create = () => run("create", failStatus, async () => {
    setStatus(null);
    const r = await libraryFiles.backup.create(includeBooks);
    if (!r) return;
    const missing = r.skippedFiles ? `. ${plural(r.skippedFiles, "book file")} couldn’t be found, but the notes are included` : "";
    const made: LastBackup = { at: Date.now(), items: r.items, size: r.size };
    setLast(made);
    void window.electronAPI?.setSetting(LAST_KEY, JSON.stringify(made));
    setStatus({ ok: true, text: `Backed up ${plural(r.items, "book")}, ${formatBytes(r.size)}${missing}` });
  });
  const pick = () => run("pick", failStatus, async () => {
    setStatus(null);
    const p = await libraryFiles.backup.pick();
    if (!p) return;
    setPreview(p);
    setMode("merge");
    setError(null);
    setOpen(true);
  });
  const restore = () => run("restore", setError, async () => {
    setError(null);
    const r = await libraryFiles.backup.restore(mode);
    if (r.restarting) return;
    setOpen(false);
    const missing = r.missingFiles ? `. ${plural(r.missingFiles, "book file")} still missing on this computer` : "";
    setStatus({
      ok: true,
      text: r.items || r.rows ? `Added ${plural(r.items, "book")}${r.rows ? `, with ${plural(r.rows, "note or detail", "notes and details")}` : ""}${missing}` : `Everything in this backup is already here${missing}`,
    });
  });

  const made = preview?.createdAt ? new Date(preview.createdAt).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" }) : "";

  return (
    <>
      <h3 className="text-title text-label">{last ? `Last backup ${agoLabel(last.at)}` : "You have no backup yet"}</h3>
      <p className="mt-1 max-w-xl text-base text-pretty text-label-secondary">
        One file with your books, notes, highlights, reading places, wikis and settings. API keys are left out.
        {last ? ` The last one holds ${plural(last.items, "book")}, ${formatBytes(last.size)}.` : ""}
      </p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button onClick={create} disabled={busy !== null} className="tabular-nums">
          {busy === "create" && <Loader2 className="animate-spin" />}
          {busy === "create" ? (percent === null ? "Saving" : `Saving, ${percent}%`) : "Back up now"}
        </Button>
        <Button variant="secondary" onClick={pick} disabled={busy !== null}>{busy === "pick" ? "Opening" : "Restore an older copy"}</Button>
      </div>
      {status && <p className="mt-3 text-sm"><StatusLine status={status} fallback="" /></p>}
      <ListGroup className="mt-6 border-t border-separator">
        <ListRow label="Include the book files" description="Makes the file bigger, and complete on a new computer">
          <Switch checked={includeBooks} onCheckedChange={setIncludeBooks} aria-label="Include the book files" />
        </ListRow>
        <ListRow label="Safety copies" description="Made before each restore and each copy you remove">
          <Button size="sm" variant="secondary" onClick={() => void libraryFiles.backup.showCopies().catch((e) => failStatus(errorText(e)))}>Show folder</Button>
        </ListRow>
      </ListGroup>

      <GlassModal
        open={open}
        onClose={() => setOpen(false)}
        dismissible={busy !== "restore"}
        hideClose={busy === "restore"}
        width={460}
        height={360}
        title="Restore this backup?"
        subtitle={preview?.name}
      >
        <GlassModal.Body className="flex flex-col gap-4">
          {preview && (
            <p className="text-base text-label-secondary">
              Made on {made}. It has {plural(preview.items, "book")}, {preview.newItems === 0 ? "all of them already in your library" : `${preview.newItems.toLocaleString()} of them new here`}
              {preview.bookFiles > 0 ? `, and ${plural(preview.bookFiles, "book file")}.` : ". Book files aren’t included."}
            </p>
          )}
          <SegmentedControl
            aria-label="How to restore"
            value={mode}
            onValueChange={setMode}
            fill
            options={[{ value: "merge", label: "Add what’s missing" }, { value: "replace", label: "Replace my library" }]}
          />
          <p className="flex items-start gap-2 text-sm text-label-secondary">
            {mode === "replace" && <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />}
            {MODE_COPY[mode]}
          </p>
          {error && <p role="alert" className="text-xs text-danger">{error}</p>}
        </GlassModal.Body>
        <GlassModal.Footer>
          <Button variant="secondary" size="sm" onClick={() => setOpen(false)} disabled={busy === "restore"}>Cancel</Button>
          <Button size="sm" variant={mode === "replace" ? "destructive" : "default"} onClick={restore} disabled={busy === "restore"}>
            {busy === "restore" && <Loader2 className="animate-spin" />}
            {mode === "replace" ? "Replace and restart" : "Add to my library"}
          </Button>
        </GlassModal.Footer>
      </GlassModal>
    </>
  );
}
