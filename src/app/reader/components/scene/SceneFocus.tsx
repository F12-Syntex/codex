"use client";

/** Marks every mention of one entity on the page while its row is hovered or focused. A style rule
 *  rather than DOM edits: the paragraphs' html belongs to React. */
export function SceneFocus({ entityId }: { entityId: string | null }) {
  if (!entityId) return null;
  const sel = `[data-wiki-id="${CSS.escape(entityId)}"]`;
  return (
    <style>{`${sel} { background: color-mix(in srgb, var(--wiki-c, var(--accent-brand)) 26%, transparent); text-decoration-style: solid; }`}</style>
  );
}
