"use client";

/** Settings › Library "Watched folders" and Settings › Storage "Backup". */

import { useEffect, useState } from "react";
import { AlertTriangle, Archive, Check, FolderOpen, Loader2, Plus, RefreshCw, X } from "@/components/icons";
import type { BackupPreview, RestoreMode, WatchState } from "@shared/library/files";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import { DuplicatesModal } from "@/components/content/duplicates-modal";
import { hasRpc } from "@/lib/ai/rpc";
import { describeImport, errorText, formatBytes, libraryFiles, onLibraryEvent, plural } from "@/lib/library/files";
import { cn } from "@/lib/utils";

type Status = { ok: boolean; text: string } | null;

function StatusLine({ status, fallback }: { status: Status; fallback: string }) {
  if (!status) return <>{fallback}</>;
  const Icon = status.ok ? Check : X;
  return (
    <span role="status" className={cn("inline-flex items-center gap-1.5", status.ok ? "text-success" : "text-danger")}>
      <Icon className="size-3.5 shrink-0" strokeWidth={2} />
      {status.text}
    </span>
  );
}

export function WatchedFoldersGroup() {
  const [state, setState] = useState<WatchState>({ enabled: false, folders: [] });
  const [busy, setBusy] = useState<"add" | "scan" | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [duplicates, setDuplicates] = useState(false);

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
        title="Watched Folders"
        footer="Comics are filed under Comics and everything else under Books. Books you removed stay removed."
      >
        {state.folders.map((f) => (
          <ListRow
            key={f.path}
            icon={<FolderOpen strokeWidth={1.75} />}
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
              className="text-label-tertiary hover:text-danger"
            >
              <X className="size-3.5" />
            </Button>
          </ListRow>
        ))}
        <ListRow
          onClick={busy ? undefined : add}
          label={
            <span className="inline-flex items-center gap-2 font-medium text-brand">
              {busy === "add" ? <Loader2 className="size-4 animate-spin" strokeWidth={2} /> : <Plus className="size-4" strokeWidth={2.25} />}
              {busy === "add" ? "Adding books…" : "Add folder…"}
            </span>
          }
        />
        {state.folders.length > 0 && (
          <>
            <ListRow label="Import new files automatically" description="As soon as a book or comic appears in a watched folder">
              <Switch
                checked={state.enabled}
                aria-label="Import new files automatically"
                onCheckedChange={(on) => run(null, async () => setState(await libraryFiles.watch.enable(on)))}
              />
            </ListRow>
            <ListRow label="Look for new files" description={<StatusLine status={status} fallback="Check every watched folder now" />}>
              <Button size="sm" variant="secondary" onClick={scan} disabled={busy !== null} className="w-24">
                <RefreshCw className={cn("size-3.5", busy === "scan" && "animate-spin")} />
                {busy === "scan" ? "Scanning" : "Scan Now"}
              </Button>
            </ListRow>
          </>
        )}
      </ListGroup>
      {state.folders.length === 0 && status && (
        <p className="-mt-5 px-3 text-xs"><StatusLine status={status} fallback="" /></p>
      )}

      <ListGroup title="Tidy Up">
        <ListRow label="Duplicates" description="Find copies of the same book and keep one, with your notes">
          <Button size="sm" variant="secondary" onClick={() => setDuplicates(true)} className="w-24">Find…</Button>
        </ListRow>
      </ListGroup>
      <DuplicatesModal open={duplicates} onClose={() => setDuplicates(false)} />
    </>
  );
}

const MODE_COPY: Record<RestoreMode, string> = {
  merge: "Adds what is missing. Everything already in your library stays exactly as it is.",
  replace: "Your library becomes the one in this backup. Codex restarts, and keeps your current library as a safety copy.",
};

export function BackupGroup() {
  const [includeBooks, setIncludeBooks] = useState(true);
  const [busy, setBusy] = useState<"create" | "pick" | "restore" | null>(null);
  const [percent, setPercent] = useState<number | null>(null);
  const [status, setStatus] = useState<Status>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<RestoreMode>("merge");
  const [error, setError] = useState<string | null>(null);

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
    setStatus({ ok: true, text: `Backed up ${plural(r.items, "item")}, ${formatBytes(r.size)}${missing}` });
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
      text: r.items || r.rows ? `Added ${plural(r.items, "item")}${r.rows ? `, with ${plural(r.rows, "note or detail", "notes and details")}` : ""}${missing}` : `Everything in this backup is already here${missing}`,
    });
  });

  const made = preview?.createdAt ? new Date(preview.createdAt).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" }) : "";

  return (
    <>
      <ListGroup title="Backup" footer="Your books, notes, highlights, reading places, wikis and settings in one file. API keys are left out.">
        <ListRow label="Include the book files" description="Makes the file bigger, and complete on a new computer">
          <Switch checked={includeBooks} onCheckedChange={setIncludeBooks} aria-label="Include the book files" />
        </ListRow>
        <ListRow label="Back up your library" description={<StatusLine status={status} fallback="Save everything to one file" />}>
          <Button size="sm" variant="secondary" onClick={create} disabled={busy !== null} className="w-24 tabular-nums">
            {busy === "create" && <Loader2 className="animate-spin" strokeWidth={1.75} />}
            {busy === "create" ? (percent === null ? "Saving" : `${percent}%`) : "Back Up…"}
          </Button>
        </ListRow>
        <ListRow label="Restore from a backup" description="You’ll see what is inside before anything changes">
          <Button size="sm" variant="secondary" onClick={pick} disabled={busy !== null} className="w-24">
            {busy === "pick" ? "Opening" : "Restore…"}
          </Button>
        </ListRow>
        <ListRow label="Safety copies" description="Kept before each restore and each duplicate you remove">
          <Button size="sm" variant="secondary" onClick={() => void libraryFiles.backup.showCopies().catch((e) => failStatus(errorText(e)))} className="w-24">Show</Button>
        </ListRow>
      </ListGroup>

      <GlassModal
        open={open}
        onClose={() => setOpen(false)}
        dismissible={busy !== "restore"}
        hideClose={busy === "restore"}
        width={460}
        title="Restore this backup?"
        subtitle={preview?.name}
        icon={
          <span className="inline-flex size-10 items-center justify-center rounded-lg bg-brand/15 text-brand">
            <Archive className="size-5" strokeWidth={1.75} />
          </span>
        }
      >
        <GlassModal.Body className="flex flex-col gap-4">
          {preview && (
            <p className="text-sm leading-relaxed text-label-secondary">
              Made on {made}. It has {plural(preview.items, "item")}, {preview.newItems === 0 ? "all of them already in your library" : `${preview.newItems.toLocaleString()} of them new here`}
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
            {mode === "replace" && <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.75} />}
            {MODE_COPY[mode]}
          </p>
          {error && <p role="alert" className="text-xs text-danger">{error}</p>}
        </GlassModal.Body>
        <GlassModal.Footer>
          <Button variant="secondary" size="sm" onClick={() => setOpen(false)} disabled={busy === "restore"}>Cancel</Button>
          <Button size="sm" variant={mode === "replace" ? "destructive" : "default"} onClick={restore} disabled={busy === "restore"}>
            {busy === "restore" && <Loader2 className="animate-spin" strokeWidth={1.75} />}
            {mode === "replace" ? "Replace and Restart" : "Add to My Library"}
          </Button>
        </GlassModal.Footer>
      </GlassModal>
    </>
  );
}
