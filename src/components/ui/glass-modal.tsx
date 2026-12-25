"use client";

/**
 * GlassModal — the one centered modal for Codex.
 * Scrim and a solid panel. Both fade in place: nothing slides, scales or springs.
 *
 * The panel keeps one height while it is open. Its body scrolls and its footer stays put, so
 * switching a tab, loading or adding a row never moves the panel. `height="fit"` is only for
 * short questions whose words don't change.
 *
 * Built on Radix Dialog: focus is trapped inside the panel, the panel itself
 * takes focus on open (no focus ring on ✕; Tab reaches the first control),
 * focus returns to the opener on close, and the rest of the page is inert to
 * pointer and assistive tech. Motion runs through `forceMount` +
 * AnimatePresence so the exit animation still plays.
 *
 *   <GlassModal open={open} onClose={close} title="Details" subtitle="…" width={560}>
 *     <GlassModal.Body>…</GlassModal.Body>
 *     <GlassModal.Footer>…buttons…</GlassModal.Footer>
 *   </GlassModal>
 */

import * as React from "react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { X } from "@/components/icons";
import { cn } from "@/lib/utils";

interface GlassModalProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  /** Leading visual in the header (icon tile, cover thumbnail…) */
  icon?: React.ReactNode;
  /** Extra controls placed left of the close button. */
  headerActions?: React.ReactNode;
  width?: number | string;
  /** Height in px, kept for as long as the modal is open and capped by the window. "fit" only when nothing inside can change. */
  height?: number | "fit";
  hideClose?: boolean;
  /** Prevent closing via scrim click / Escape (e.g. while busy). */
  dismissible?: boolean;
  className?: string;
  children?: React.ReactNode;
}

function GlassModalRoot({
  open,
  onClose,
  title,
  subtitle,
  icon,
  headerActions,
  width = 520,
  height = 560,
  hideClose = false,
  dismissible = true,
  className,
  children,
}: GlassModalProps) {
  const reduce = useReducedMotion();
  const fade = { duration: reduce ? 0 : 0.12, ease: "linear" } as const;
  const panelRef = React.useRef<HTMLDivElement>(null);

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <AnimatePresence>
        {open && (
          <DialogPrimitive.Portal forceMount>
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-8">
              <DialogPrimitive.Overlay asChild forceMount>
                <motion.div
                  className="absolute inset-0 bg-[var(--scrim)]"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={fade}
                />
              </DialogPrimitive.Overlay>
              <DialogPrimitive.Content
                asChild
                forceMount
                aria-modal="true"
                // No subtitle → no description; say so explicitly (Radix warns otherwise).
                {...(subtitle ? {} : { "aria-describedby": undefined })}
                // Focus the panel, not its first control: opening Details or Recap
                // shouldn't paint a focus ring on ✕. An `autoFocus` child (e.g. a
                // confirm button) has already taken focus by now and keeps it.
                onOpenAutoFocus={(e) => {
                  e.preventDefault();
                  const panel = panelRef.current;
                  if (panel && !panel.contains(document.activeElement)) panel.focus({ preventScroll: true });
                }}
                // Esc is the modal's alone: keep it from reaching window-level
                // handlers (e.g. the reader's Esc chain, which closes the window).
                onEscapeKeyDown={(e) => {
                  e.stopPropagation();
                  if (!dismissible) e.preventDefault();
                }}
                onPointerDownOutside={(e) => {
                  if (!dismissible) e.preventDefault();
                }}
                onInteractOutside={(e) => {
                  if (!dismissible) e.preventDefault();
                }}
              >
                <motion.div
                  ref={panelRef}
                  tabIndex={-1}
                  className={cn(
                    "glass-thick relative flex flex-col overflow-hidden rounded-2xl text-label outline-none",
                    className,
                  )}
                  style={{ width, maxWidth: "100%", maxHeight: "100%", height: height === "fit" ? undefined : height }}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={fade}
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Radix needs a title for assistive tech even when none is shown. */}
                  {!title && <DialogPrimitive.Title className="sr-only">Dialog</DialogPrimitive.Title>}
                  {(title || !hideClose) && (
                    <div className="flex shrink-0 items-start gap-3 px-6 pt-6 pb-4">
                      {icon && <div className="shrink-0">{icon}</div>}
                      <div className="min-w-0 flex-1">
                        {title && (
                          <DialogPrimitive.Title asChild>
                            <h2 className="text-title truncate font-display text-label">{title}</h2>
                          </DialogPrimitive.Title>
                        )}
                        {subtitle && (
                          <DialogPrimitive.Description asChild>
                            <p className="mt-1 text-sm text-label-secondary">{subtitle}</p>
                          </DialogPrimitive.Description>
                        )}
                      </div>
                      {headerActions}
                      {!hideClose && (
                        <DialogPrimitive.Close asChild>
                          <button
                            type="button"
                            aria-label="Close"
                            className="focus-ring pressable -mt-0.5 -mr-1 inline-flex size-8 shrink-0 items-center justify-center rounded-md text-label-secondary hover:bg-fill-secondary hover:text-label"
                          >
                            <X className="size-4.5" />
                          </button>
                        </DialogPrimitive.Close>
                      )}
                    </div>
                  )}
                  {children}
                </motion.div>
              </DialogPrimitive.Content>
            </div>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}

function GlassModalBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("min-h-0 flex-1 overflow-y-auto px-6 pb-6", className)} {...props} />;
}

function GlassModalFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-end gap-2 border-t border-separator px-6 py-4",
        className,
      )}
      {...props}
    />
  );
}

export const GlassModal = Object.assign(GlassModalRoot, {
  Body: GlassModalBody,
  Footer: GlassModalFooter,
});

export default GlassModal;
