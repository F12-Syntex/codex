"use client";

/** Bringing books in: from the file dialog, by dropping files or folders on the window, or from a watched folder. */

import * as React from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { FilePlus } from "@/components/icons";
import type { LibraryToast } from "@/components/library/toasts";
import { describeImport, errorText, libraryFiles, onLibraryEvent } from "@/lib/library/files";
import { reportImport } from "@/lib/library/import-log";
import type { ImportPlace, ImportResult } from "@shared/library/files";

const say = (message: string, more?: Partial<LibraryToast>): LibraryToast => ({ id: "import", message, ...more });

/** Runs imports, says how they went, and writes them down for Organise. */
export function useImport({ section, view }: ImportPlace, toast: (t: LibraryToast) => void) {
  const running = React.useRef(0);

  const report = React.useCallback((r: ImportResult) => {
    const { text, ok } = describeImport(r);
    reportImport({ kind: "done", result: r, text, ok });
    toast(say(text, ok ? undefined : { tone: "danger" }));
  }, [toast]);

  React.useEffect(() => onLibraryEvent((e) => {
    if (e.type === "watched") report(e.result);
    else if (e.type === "import" && running.current > 0 && e.done < e.total) {
      reportImport({ kind: "busy", done: e.done, total: e.total });
      if (e.total > 1) toast(say(`Adding ${e.done + 1} of ${e.total}`, { busy: true }));
    }
  }), [report, toast]);

  const run = React.useCallback(async (job: () => Promise<ImportResult | null>): Promise<ImportResult | null> => {
    running.current++;
    try {
      const r = await job();
      if (r) report(r);
      return r;
    } catch (e) {
      reportImport({ kind: "failed", text: errorText(e) });
      toast(say(errorText(e), { tone: "danger" }));
      return null;
    } finally {
      running.current--;
    }
  }, [report, toast]);

  const choose = React.useCallback(() => run(() => libraryFiles.importDialog({ section, view })), [run, section, view]);
  const add = React.useCallback((paths: string[]) => {
    toast(say("Adding books", { busy: true }));
    return run(() => libraryFiles.importPaths(paths, { section, view }));
  }, [run, toast, section, view]);

  return { choose, add };
}

const hasFiles = (e: DragEvent): boolean => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files");

export function DropOverlay({ onDrop, target }: { onDrop: (paths: string[]) => unknown; target: string }) {
  const reduce = useReducedMotion();
  const [over, setOver] = React.useState(false);

  React.useEffect(() => {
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
    const listeners = { dragenter: enter, dragover: move, dragleave: leave, drop, dragstart: start, dragend: end } as const;
    for (const [type, fn] of Object.entries(listeners)) window.addEventListener(type, fn as EventListener);
    return () => {
      for (const [type, fn] of Object.entries(listeners)) window.removeEventListener(type, fn as EventListener);
    };
  }, [onDrop]);

  return (
    <AnimatePresence>
      {over && (
        <motion.div
          key="drop"
          className="pointer-events-none fixed inset-0 z-[110] bg-canvas p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 0.96 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduce ? 0 : 0.16 }}
        >
          <div className="flex h-full flex-col items-center justify-center rounded-2xl border-2 border-dashed border-brand text-center">
            <FilePlus className="mb-4 size-10 text-brand" />
            <p className="text-title text-label">Drop to add to {target}</p>
            <p className="mt-1 text-base text-label-secondary">Books, or whole folders of them</p>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
