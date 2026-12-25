"use client";

import { GlassModal } from "@/components/ui/glass-modal";
import { Keys } from "@/components/ui/kbd";
import { SHORTCUT_REGISTRY } from "@/lib/shortcuts";

export function ShortcutsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const groups = [...new Set(SHORTCUT_REGISTRY.map((s) => s.category))];
  return (
    <GlassModal open={open} onClose={onClose} title="Keyboard shortcuts" width={680} height={680}>
      <GlassModal.Body>
        <div className="columns-2 gap-10">
          {groups.map((g) => (
            <section key={g} className="mb-5 break-inside-avoid">
              <h3 className="mb-1 text-base font-bold text-label">{g}</h3>
              {SHORTCUT_REGISTRY.filter((s) => s.category === g).map((s) => (
                <div key={s.id} className="flex h-9.5 items-center justify-between gap-3 border-t border-separator text-sm text-label">
                  {s.label}
                  <Keys keys={s.keys} />
                </div>
              ))}
            </section>
          ))}
        </div>
      </GlassModal.Body>
    </GlassModal>
  );
}
