"use client";

/**
 * A book illustration, large: wheel or +/− to zoom, drag or arrows to pan, double-click to toggle,
 * ←/→ for the chapter's other illustrations, Esc to close.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { motion, useReducedMotion } from "motion/react";
import { ChevronLeft, ChevronRight, Minus, Plus, Scan, X } from "@/components/icons";
import { clampView, FIT, fittedSize, MAX_SCALE, zoomAt, type Size, type View } from "@shared/find/zoom";
import { ChromeButton, PillDivider } from "../chrome";

export interface ViewerImage {
  src: string;
  alt: string;
}

interface ImageViewerProps {
  images: ViewerImage[];
  index: number;
  onIndexChange: (i: number) => void;
  onClose: () => void;
}

const STEP = 1.4;
const PAN = 80;
/** Room around the fitted image. */
const MARGIN = 28;

export function ImageViewer({ images, index, onIndexChange, onClose }: ImageViewerProps) {
  const reduce = useReducedMotion();
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<Size>({ w: 0, h: 0 });
  const [natural, setNatural] = useState<Size>({ w: 0, h: 0 });
  const [view, setView] = useState<View>(FIT);
  const drag = useRef<{ x: number; y: number; from: View } | null>(null);
  const [dragging, setDragging] = useState(false);
  const image = images[index];
  const fitted = fittedSize(natural, { w: stage.w - 2 * MARGIN, h: stage.h - 2 * MARGIN });
  const many = images.length > 1;

  const zoom = useCallback((factor: number, at = { x: 0, y: 0 }) => {
    setView((v) => zoomAt(v, factor, at, fitted, stage));
  }, [fitted, stage]);
  const pan = (dx: number, dy: number) => setView((v) => clampView({ ...v, x: v.x + dx, y: v.y + dy }, fitted, stage));
  const go = (d: 1 | -1) => {
    if (!many) return;
    setView(FIT);
    onIndexChange((index + d + images.length) % images.length);
  };

  const fromCentre = (e: { clientX: number; clientY: number }) => {
    const r = stageRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 };
  };

  const zoomRef = useRef(zoom);
  useEffect(() => { zoomRef.current = zoom; });
  // A ref callback, not an effect: the dialog's portal mounts its content after this component.
  const setStageEl = useCallback((el: HTMLDivElement | null) => {
    stageRef.current = el;
    if (!el) return;
    const measure = () => setStage({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // Non-passive: the wheel zooms instead of scrolling.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      zoomRef.current(Math.exp(-e.deltaY * 0.0022), { x: e.clientX - r.left - r.width / 2, y: e.clientY - r.top - r.height / 2 });
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      ro.disconnect();
      el.removeEventListener("wheel", onWheel);
      stageRef.current = null;
    };
  }, []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const zoomed = view.scale > 1;
    const act = ({
      "+": () => zoom(STEP), "=": () => zoom(STEP), "-": () => zoom(1 / STEP), "0": () => setView(FIT),
      ArrowLeft: () => (zoomed ? pan(PAN, 0) : go(-1)),
      ArrowRight: () => (zoomed ? pan(-PAN, 0) : go(1)),
      ArrowUp: () => pan(0, PAN),
      ArrowDown: () => pan(0, -PAN),
    } as Record<string, () => void>)[e.key];
    // Nothing typed here may reach the reader underneath (page turns, Space = read aloud).
    if (e.key !== "Tab" && e.key !== "Escape") e.stopPropagation();
    if (act && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      act();
    }
  };

  return (
    <Dialog.Root open onOpenChange={(o) => { if (!o) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay asChild>
          <motion.div
            className="app-no-drag fixed inset-0 z-[100] bg-canvas/90 backdrop-blur-md"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: reduce ? 0 : 0.2 }}
          />
        </Dialog.Overlay>
        <Dialog.Content
          aria-modal="true"
          aria-describedby={undefined}
          data-image-viewer
          className="app-no-drag fixed inset-0 z-[101] flex flex-col text-label outline-none"
          onKeyDown={onKeyDown}
          onEscapeKeyDown={(e) => e.stopPropagation()}
          onOpenAutoFocus={(e) => { e.preventDefault(); (e.currentTarget as HTMLElement).focus(); }}
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <Dialog.Title className="sr-only">{image.alt || "Illustration"}</Dialog.Title>
          <div
            ref={setStageEl}
            className="relative min-h-0 flex-1 touch-none overflow-hidden"
            style={{ cursor: view.scale > 1 ? (dragging ? "grabbing" : "grab") : "zoom-in" }}
            onClick={(e) => { if (e.target === e.currentTarget && view.scale === 1) onClose(); }}
            onDoubleClick={(e) => { if (view.scale > 1) setView(FIT); else zoom(2.5, fromCentre(e)); }}
            onPointerDown={(e) => {
              if (e.button !== 0 || view.scale === 1) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, y: e.clientY, from: view };
              setDragging(true);
            }}
            onPointerMove={(e) => {
              const d = drag.current;
              if (d) setView(clampView({ ...d.from, x: d.from.x + e.clientX - d.x, y: d.from.y + e.clientY - d.y }, fitted, stage));
            }}
            onPointerUp={() => { drag.current = null; setDragging(false); }}
            onPointerCancel={() => { drag.current = null; setDragging(false); }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={index}
              src={image.src}
              alt={image.alt}
              draggable={false}
              onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
              className="absolute top-1/2 left-1/2 max-w-none rounded-sm select-none"
              style={{
                width: fitted.w || undefined,
                height: fitted.h || undefined,
                opacity: fitted.w ? 1 : 0,
                transform: `translate(-50%, -50%) translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
                transition: dragging || reduce ? "none" : "transform 0.18s cubic-bezier(0.32, 0.72, 0, 1), opacity 0.18s",
              }}
            />
          </div>

          <div className="flex shrink-0 flex-col items-center gap-2 px-8 pt-3 pb-4">
            {image.alt && <p className="max-w-2xl text-center font-display text-sm text-label-secondary select-text">{image.alt}</p>}
            <div className="glass-thin flex h-10 items-center gap-0.5 rounded-full p-1">
              {many && (
                <>
                  <ChromeButton onClick={() => go(-1)} aria-label="Previous illustration" title="Previous illustration (←)"><ChevronLeft strokeWidth={1.75} /></ChromeButton>
                  <span className="min-w-12 text-center text-xs tabular-nums text-label-secondary">{index + 1} of {images.length}</span>
                  <ChromeButton onClick={() => go(1)} aria-label="Next illustration" title="Next illustration (→)"><ChevronRight strokeWidth={1.75} /></ChromeButton>
                  <PillDivider />
                </>
              )}
              <ChromeButton onClick={() => zoom(1 / STEP)} disabled={view.scale <= 1} aria-label="Zoom out" title="Zoom out (−)"><Minus strokeWidth={1.75} /></ChromeButton>
              <span aria-live="polite" className="min-w-12 text-center text-xs tabular-nums text-label-secondary">{Math.round(view.scale * 100)}%</span>
              <ChromeButton onClick={() => zoom(STEP)} disabled={view.scale >= MAX_SCALE} aria-label="Zoom in" title="Zoom in (+)"><Plus strokeWidth={1.75} /></ChromeButton>
              <ChromeButton onClick={() => setView(FIT)} disabled={view.scale === 1} aria-label="Fit to window" title="Fit to window (0)"><Scan strokeWidth={1.75} /></ChromeButton>
              <PillDivider />
              <Dialog.Close asChild>
                <ChromeButton aria-label="Close" title="Close (Esc)"><X strokeWidth={1.75} /></ChromeButton>
              </Dialog.Close>
            </div>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
