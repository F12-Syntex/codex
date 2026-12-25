"use client";

/** Leaving the book for the web is always asked first, with the full address in view. */

import { useState } from "react";
import { ExternalLink } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";

export function ExternalLinkDialog({ url, onClose }: { url: string | null; onClose: () => void }) {
  // Keep the address while the dialog animates out.
  const [shown, setShown] = useState(url);
  const [failed, setFailed] = useState(false);
  if (url && url !== shown) {
    setShown(url);
    setFailed(false);
  }
  const host = shown ? new URL(shown).host : "";

  const open = async () => {
    if (!shown) return;
    try {
      await window.electronAPI?.openExternal(shown);
      onClose();
    } catch {
      setFailed(true);
    }
  };

  return (
    <GlassModal open={url !== null} onClose={onClose} title="Open this link?" subtitle={`It opens ${host} in your browser.`} width={440} height={260}>
      <GlassModal.Body>
        <p className="rounded-md bg-fill-tertiary px-3 py-2 text-xs break-all text-label-secondary select-text">{shown}</p>
        {failed && <p role="alert" className="mt-2 text-xs text-danger">The link couldn’t be opened.</p>}
      </GlassModal.Body>
      <GlassModal.Footer>
        <Button variant="secondary" onClick={onClose}>Stay here</Button>
        <Button autoFocus onClick={() => void open()}>
          <ExternalLink strokeWidth={1.75} />
          Open link
        </Button>
      </GlassModal.Footer>
    </GlassModal>
  );
}
