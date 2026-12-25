"use client";

/** Audio of premium voices, kept so hearing it again is free. Clearing it means paying again, so it asks. */

import * as React from "react";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { MenuSelect } from "@/components/ui/menu-select";
import { formatBytes } from "@/lib/library/files";
import { useSavedAudio } from "@/lib/speech/premium";

const LIMITS = [
  { value: "1024", label: "1 GB" },
  { value: "2048", label: "2 GB" },
  { value: "5120", label: "5 GB" },
  { value: "20480", label: "20 GB" },
  { value: "none", label: "No limit" },
];

export function SavedAudioGroup() {
  const { saved, setLimit, clear } = useSavedAudio();
  const [asking, setAsking] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const attempt = (work: Promise<void>) => {
    setFailed(false);
    work.catch(() => setFailed(true));
  };
  if (!saved) return null;
  return (
    <ListGroup title="Saved audio" footer={failed ? <span role="alert" className="text-danger">That didn&apos;t work. Try again.</span> : "What a premium voice has read is kept on this computer, so hearing it again is free. When it's full, what you haven't heard for longest goes first."}>
      <ListRow label="Premium voices" description={saved.clips ? formatBytes(saved.bytes) : "Nothing saved yet"}>
        <Button size="sm" variant="secondary" disabled={!saved.clips} onClick={() => setAsking(true)}>Clear</Button>
      </ListRow>
      <ListRow label="Space to use">
        <MenuSelect label="Space for saved audio" value={saved.limitMb === null ? "none" : String(saved.limitMb)} onValueChange={(v) => attempt(setLimit(v === "none" ? null : Number(v)))} options={LIMITS} className="w-28" />
      </ListRow>
      <GlassModal open={asking} onClose={() => setAsking(false)} title="Clear saved audio?" width={420} height="fit">
        <GlassModal.Body><p className="text-base text-label-secondary">You will pay again to hear these passages in a premium voice. Your books and places stay.</p></GlassModal.Body>
        <GlassModal.Footer>
          <Button variant="secondary" autoFocus onClick={() => setAsking(false)}>Cancel</Button>
          <Button variant="destructive" onClick={() => { setAsking(false); attempt(clear()); }}>Clear audio</Button>
        </GlassModal.Footer>
      </GlassModal>
    </ListGroup>
  );
}
