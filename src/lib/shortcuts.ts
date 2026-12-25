export interface ShortcutDefinition {
  id: string;
  label: string;
  keys: string;
  category: string;
  /** "reader": works in the book window only; listed in the panel, ignored by the library. */
  scope?: "reader";
  /** Listed for reference; handled by the library grid or by `useReaderKeys`, not from this list. */
  grid?: boolean;
}

export const SHORTCUT_REGISTRY: ShortcutDefinition[] = [
  { id: "search", label: "Search and commands", keys: "Ctrl+K", category: "General" },
  { id: "text-search", label: "Search inside books", keys: "Ctrl+Shift+F", category: "General" },
  { id: "import", label: "Import", keys: "Ctrl+I", category: "General" },
  { id: "toggle-sidebar", label: "Show or hide the sidebar", keys: "Ctrl+B", category: "Navigation" },
  { id: "switch-books", label: "All books", keys: "Ctrl+1", category: "Navigation" },
  { id: "grid-view", label: "Covers", keys: "Ctrl+Shift+G", category: "View" },
  { id: "list-view", label: "List", keys: "Ctrl+Shift+L", category: "View" },
  { id: "reader-find", label: "Find in book", keys: "Ctrl+F", category: "Reading", scope: "reader" },
  { id: "reader-goto", label: "Go to chapter or %", keys: "Ctrl+G", category: "Reading", scope: "reader" },
  { id: "reader-back", label: "Back after a jump", keys: "Alt+Left", category: "Reading", scope: "reader" },
  { id: "reader-forward", label: "Forward", keys: "Alt+Right", category: "Reading", scope: "reader" },
  { id: "reader-original", label: "Show the original text", keys: "O", category: "Reading", scope: "reader" },
  { id: "reader-ruler", label: "Reading ruler", keys: "Shift+R", category: "Reading", scope: "reader" },
  { id: "reader-ruler-move", label: "Move the ruler line by line", keys: "↑+↓", category: "Reading", scope: "reader" },
  { id: "reader-auto-turn", label: "Auto page turn", keys: "Shift+T", category: "Reading", scope: "reader" },
  { id: "reader-auto-turn-pause", label: "Pause auto page turn", keys: "Space", category: "Reading", scope: "reader" },
  { id: "reader-bookmark", label: "Bookmark this page", keys: "Ctrl+B", category: "Reading", scope: "reader", grid: true },
  { id: "reader-help", label: "Show or hide help", keys: "S", category: "Reading", scope: "reader", grid: true },
  { id: "reader-focus", label: "Focus on the text", keys: "F", category: "Reading", scope: "reader", grid: true },
  { id: "reader-fullscreen", label: "Full screen", keys: "F11", category: "Reading", scope: "reader", grid: true },
  { id: "reader-leave", label: "Back to the library", keys: "Ctrl+W", category: "Reading", scope: "reader", grid: true },
  { id: "grid-move", label: "Move between books", keys: "←+↑+↓+→", category: "Books", grid: true },
  { id: "grid-quick-look", label: "Quick look", keys: "Space", category: "Books", grid: true },
  { id: "grid-open", label: "Open book", keys: "Enter", category: "Books", grid: true },
];

export interface ParsedKeys {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}

export function parseKeys(keys: string): ParsedKeys {
  const parts = keys.split("+");
  return {
    ctrl: parts.includes("Ctrl"),
    shift: parts.includes("Shift"),
    alt: parts.includes("Alt"),
    key: parts[parts.length - 1].toLowerCase(),
  };
}

export function matchesShortcut(event: KeyboardEvent, parsed: ParsedKeys): boolean {
  return (
    event.ctrlKey === parsed.ctrl &&
    event.shiftKey === parsed.shift &&
    event.altKey === parsed.alt &&
    event.key.toLowerCase() === parsed.key
  );
}

/**
 * True when window-level shortcuts should stand down: the user is typing in a
 * field, or a modal (GlassModal, Spotlight, a dock panel) owns the keyboard.
 */
export function shouldIgnoreShortcut(event: KeyboardEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (
    target &&
    (target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.isContentEditable)
  ) {
    return true;
  }
  return document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]') !== null;
}

/** A dialog or the reader's image viewer covers the page. */
export function modalOpen(): boolean {
  return document.querySelector('[aria-modal="true"], [data-image-viewer]') !== null;
}

/** Space presses this control: it was reached with the keyboard. (A button that was just clicked keeps focus, but nobody is aiming at it.) */
export function spaceActivates(target: EventTarget | null): boolean {
  return target instanceof Element && target.matches('button, a, select, summary, [role="button"], [role="switch"], [role="tab"], [role="radio"], [role="slider"], [role^="menuitem"], [role="option"]') && target.matches(":focus-visible");
}
