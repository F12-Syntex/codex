"use client";

/** Right click on a name in the text. */

import { useReaderSession } from "@/lib/shell/reader-session";
import { useEffect, useRef } from "react";
import { ExternalLink, GitBranch, MessageCircle } from "@/components/icons";
import { motion, useReducedMotion } from "motion/react";
import type { WikiEntryType } from "@shared/knowledge/types";
import { WIKI_TYPE_META } from "@/lib/wiki-type-meta";

interface EntityContextMenuProps {
  entity: { id: string; name: string; type: WikiEntryType; color: string };
  x: number;
  y: number;
  onSimulate: () => void;
  onOpenWiki: () => void;
  /** Ask the assistant about this entity. */
  onAsk?: () => void;
  onClose: () => void;
}

export function EntityContextMenu({
  entity,
  x,
  y,
  onSimulate,
  onOpenWiki,
  onAsk,
  onClose,
}: EntityContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();

  // Position adjustment to keep menu in viewport
  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const rect = menu.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect.right > vw - 8) {
      menu.style.left = `${vw - rect.width - 8}px`;
    }
    if (rect.bottom > vh - 8) {
      menu.style.top = `${vh - rect.height - 8}px`;
    }
  }, []);

  // The book stepped behind the library: the menu goes with it, so it can't hold on to Escape.
  const session = useReaderSession();
  const parked = !!session && !session.shown;
  useEffect(() => {
    if (parked) onClose();
  }, [parked, onClose]);

  // Dismiss on click outside, Escape, scroll
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        e.stopPropagation();
      }
    };
    const handleScroll = () => onClose();

    const timer = setTimeout(() => {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKey, true);
      window.addEventListener("scroll", handleScroll, true);
    }, 10);

    return () => {
      clearTimeout(timer);
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKey, true);
      window.removeEventListener("scroll", handleScroll, true);
    };
  }, [onClose]);

  // Keyboard reach: take focus on open (the menu itself, so a pointer-opened
  // menu shows no highlight), ↑/↓/Home/End rove between items, and focus
  // returns to where it was when the menu closes.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    menuRef.current?.focus({ preventScroll: true });
    return () => {
      if (previous && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  const handleMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const items = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [],
    );
    // Activation keys stay in the menu (Space would also toggle read-aloud).
    if (e.key === " " || e.key === "Enter") { e.stopPropagation(); return; }
    if (items.length === 0) return;
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next: number | null = null;
    if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) next = index < 0 ? 0 : (index + 1) % items.length;
    else if (e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)) next = index <= 0 ? items.length - 1 : index - 1;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = items.length - 1;
    if (next === null) return;
    // Arrows also turn pages on window — keep them in the menu.
    e.preventDefault();
    e.stopPropagation();
    items[next].focus();
  };

  return (
    <motion.div
      ref={menuRef}
      role="menu"
      aria-label={`${entity.name}: what to do`}
      tabIndex={-1}
      onKeyDown={handleMenuKeyDown}
      className="glass-menu fixed z-60 w-60 rounded-xl p-1 text-label outline-none"
      style={{ left: x, top: y }}
      initial={{ opacity: 0, y: reduce ? 0 : -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: reduce ? 0 : 0.12 }}
    >
      <div className="mb-1 border-b border-separator px-2.5 pt-1.5 pb-2">
        <p className="truncate text-sm font-bold">{entity.name}</p>
        <p className="text-xs text-label-secondary">{WIKI_TYPE_META[entity.type]?.label ?? "From the story"}</p>
      </div>
      {onAsk && <MenuItem icon={<MessageCircle />} onSelect={() => { onAsk(); onClose(); }}>Ask about this</MenuItem>}
      <MenuItem icon={<ExternalLink />} onSelect={() => { onOpenWiki(); onClose(); }}>Open in the story wiki</MenuItem>
      <MenuItem icon={<GitBranch />} onSelect={() => { onSimulate(); onClose(); }}>Try a “what if”</MenuItem>
    </motion.div>
  );
}

function MenuItem({ icon, children, onSelect }: { icon: React.ReactNode; children: React.ReactNode; onSelect: () => void }) {
  return (
    <div
      role="menuitem"
      tabIndex={-1}
      onMouseEnter={(e) => e.currentTarget.focus()}
      // Hand focus back to the menu (not <body>) so the keyboard stays in it.
      onMouseLeave={(e) => e.currentTarget.closest<HTMLElement>('[role="menu"]')?.focus({ preventScroll: true })}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(); }
      }}
      className="flex h-8.5 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm outline-none select-none focus:bg-fill-secondary [&_svg]:size-4 [&_svg]:text-label-secondary focus:[&_svg]:text-label"
    >
      {icon}
      {children}
    </div>
  );
}
