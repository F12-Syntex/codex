"use client";

/**
 * Drop files or folders anywhere in the window to import them, and the small notice that reports
 * every import: dropped, chosen in the dialog, or brought in by a watched folder.
 * Drop zone structure after 21st.dev "File dropzone" (joyco, id 19201).
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, BookPlus, Check, Loader2 } from "@/components/icons";
import type { ImportPlace, ImportResult } from "@shared/library/files";
import { describeImport, errorText, libraryFiles, onLibraryEvent } from "@/lib/library/files";

type Notice = { kind: "busy" | "done" | "problem"; text: string };

const SHOW_MS = 5000;

/** Runs imports one at a time from the shell and keeps the notice in step. */
export function useImport(place: ImportPlace) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(0);

  const show = useCallback((n: Notice) => {
    if (timer.current) clearTimeout(timer.current);
    setNotice(n);
    if (n.kind !== "busy") timer.current = setTimeout(() => setNotice(null), SHOW_MS);
  }, []);
  const report = useCallback((r: ImportResult) => {
    const { text, ok } = describeImport(r);
    show({ kind: ok ? "done" : "problem", text });
  }, [show]);

  useEffect(() => {
    const off = onLibraryEvent((e) => {
      if (e.type === "watched") report(e.result);
      else if (e.type === "import" && running.current > 0 && e.total > 1 && e.done < e.total) {
        show({ kind: "busy", text: `Importing ${e.done + 1} of ${e.total}…` });
      }
    });
    return () => {
      off();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [report, show]);

  const run = useCallback(async (job: () => Promise<ImportResult | null>): Promise<ImportResult | null> => {
    running.current++;
    try {
      const r = await job();
      if (r) report(r);
      return r;
    } catch (e) {
      show({ kind: "problem", text: errorText(e) });
      return null;
    } finally {
      running.current--;
    }
  }, [report, show]);

  const { section, view } = place;
  const choose = useCallback(() => run(() => libraryFiles.importDialog({ section, view })), [run, section, view]);
  const add = useCallback((paths: string[]) => {
    show({ kind: "busy", text: "Importing…" });
    return run(() => libraryFiles.importPaths(paths, { section, view }));
  }, [run, show, section, view]);

  return { notice, choose, add };
}

export function ImportNotice({ notice }: { notice: Notice | null }) {
  const reduce = useReducedMotion();
  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-14 z-[90] flex justify-center">
      <AnimatePresence>
        {notice && (
          <motion.div
            key="notice"
            className="glass-thick flex h-10 max-w-lg items-center gap-2.5 rounded-full px-4 text-sm text-label"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.98 }}
            transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34 }}
          >
            {notice.kind === "busy" ? (
              <Loader2 className="size-4 shrink-0 animate-spin text-label-secondary" strokeWidth={1.75} />
            ) : notice.kind === "done" ? (
              <Check className="size-4 shrink-0 text-success" strokeWidth={2.25} />
            ) : (
              <AlertTriangle className="size-4 shrink-0 text-warning" strokeWidth={1.75} />
            )}
            <span className="truncate tabular-nums">{notice.text}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");

export function DropOverlay({ onDrop, target }: { onDrop: (paths: string[]) => unknown; target: string }) {
  const reduce = useReducedMotion();
  const [over, setOver] = useState(false);

  useEffect(() => {
    let depth = 0;
    let internal = false; // dragging a cover inside the app also reports "Files"
    const enter = (e: DragEvent) => {
      if (internal || !hasFiles(e)) return;
      e.preventDefault();
      depth++;
      setOver(true);
    };
    const move = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); // without this the window would navigate to the dropped file
      e.dataTransfer!.dropEffect = internal ? "none" : "copy";
    };
    const leave = () => {
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const drop = (e: DragEvent) => {
      depth = 0;
      setOver(false);
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (internal) return;
      const paths = Array.from(e.dataTransfer!.files).map((f) => window.electronAPI?.getPathForFile?.(f) ?? "").filter(Boolean);
      if (paths.length) onDrop(paths);
    };
    const start = () => { internal = true; };
    const end = () => { internal = false; };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragover", move);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    window.addEventListener("dragstart", start);
    window.addEventListener("dragend", end);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragover", move);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
      window.removeEventListener("dragstart", start);
      window.removeEventListener("dragend", end);
    };
  }, [onDrop]);

  return (
    <AnimatePresence>
      {over && (
        <motion.div
          key="drop"
          className="pointer-events-none fixed inset-0 z-[110] bg-[var(--scrim)] p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0 : 0.16 }}
        >
          <div className="flex h-full flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-brand text-center">
            <motion.span
              className="mb-2 inline-flex size-16 items-center justify-center rounded-2xl bg-brand text-brand-fg shadow-lg"
              initial={reduce ? false : { y: 10, scale: 0.9 }}
              animate={{ y: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 380, damping: 22 }}
            >
              <BookPlus className="size-7" strokeWidth={1.75} />
            </motion.span>
            <p className="text-title font-display text-label">Drop to add to {target}</p>
            <p className="text-sm text-label-secondary">Books, comics or whole folders. Comics go to Comics by themselves.</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
