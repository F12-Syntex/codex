"use client";

import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import type { MockItem } from "@/lib/mock-data";
import { plural } from "@/lib/stats/format";

/** Says what goes and what stays before books leave the library. */
export function RemoveBooksDialog({ items, open, onClose, onConfirm }: { items: MockItem[]; open: boolean; onClose: () => void; onConfirm: () => void }) {
  const one = items.length === 1;
  return (
    <GlassModal
      open={open}
      onClose={onClose}
      title={one ? `Remove ${items[0].title}?` : `Remove ${plural(items.length, "book")}?`}
      width={440}
      height="fit"
      hideClose
    >
      <GlassModal.Body>
        <p className="text-base text-pretty text-label-secondary">
          {one ? "It leaves" : "They leave"} your shelves and collections, with the rating and tags. The {one ? "file stays" : "files stay"} on your computer, so you can add {one ? "it" : "them"} again.
        </p>
      </GlassModal.Body>
      <GlassModal.Footer>
        <Button variant="secondary" size="sm" onClick={onClose}>Cancel</Button>
        <Button variant="destructive" size="sm" autoFocus onClick={() => { onConfirm(); onClose(); }}>Remove</Button>
      </GlassModal.Footer>
    </GlassModal>
  );
}
