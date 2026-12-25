"use client";

/**
 * "Last time" as a dialog. Without `open` it shows itself when a recap is due (main decides: after some
 * hours away, or several chapters since the last one). With `listen` it reads itself aloud once ready.
 */

import * as React from "react";
import { Headphones, Square } from "@/components/icons";
import { GlassModal } from "@/components/ui/glass-modal";
import { Button } from "@/components/ui/button";
import { chapters as chaptersBridge } from "@/lib/ai/bridge";
import { RecapBody, useRecapReader, type RecapSpeech } from "./scene/RecapBody";

export interface RecapSheetProps {
  filePath: string;
  bookTitle?: string;
  /** Controlled open. When omitted the dialog opens by itself when a recap is due. */
  open?: boolean;
  onClose?: () => void;
  /** Someone in the recap was clicked: open their card there. */
  onEntityClick?: (entityId: string, rect: DOMRect) => void;
  /** The reader's voice settings; without them there is no Listen button. */
  speech?: RecapSpeech;
  /** Read it aloud as soon as it is ready. */
  listen?: boolean;
  /** Reading aloud is about to start: silence anything else. */
  onListen?: () => void;
  /** Names chapters as the reader's list does. */
  chapterLabel?: (chapterIndex: number) => string;
}

export function RecapSheet({ filePath, bookTitle, open, onClose, onEntityClick, speech, listen = false, onListen, chapterLabel }: RecapSheetProps) {
  const controlled = open !== undefined;
  const [dismissed, setDismissed] = React.useState(false);
  const [due, setDue] = React.useState(false);
  const isOpen = controlled ? open : due && !dismissed;
  const reader = useRecapReader({ filePath, bookTitle, shown: isOpen, speech, onListen, chapterLabel });
  const { recap, canListen, reading, listen: readAloud, stop } = reader;

  // Once due it stays open, whatever main says next.
  if (recap.status?.due && !due) setDue(true);

  const autoStarted = React.useRef(false);
  React.useEffect(() => {
    if (!listen || !isOpen || !canListen || autoStarted.current) return;
    autoStarted.current = true;
    readAloud();
  }, [listen, isOpen, canListen, readAloud]);

  const close = () => {
    recap.markSeen();
    setDismissed(true);
    onClose?.();
  };
  const disable = async () => {
    await chaptersBridge.setPrefs(filePath, { recapOnReopen: false }).catch(() => undefined);
    close();
  };

  return (
    <GlassModal open={isOpen} onClose={close} title="Last time" subtitle={reader.span} width={520}>
      <GlassModal.Body><RecapBody reader={reader} filePath={filePath} onEntityClick={onEntityClick} /></GlassModal.Body>
      <GlassModal.Footer className="justify-between">
        {controlled ? <span /> : <Button variant="ghost" onClick={() => void disable()}>Don’t show for this book</Button>}
        <div className="flex items-center gap-2">
          {canListen && (
            <Button variant="secondary" onClick={reading ? stop : readAloud}>
              {reading ? <Square className="fill-current" /> : <Headphones />}
              {reading ? "Stop" : "Listen"}
            </Button>
          )}
          {/* Focus starts on the main action. */}
          <Button onClick={close} autoFocus>Keep reading</Button>
        </div>
      </GlassModal.Footer>
    </GlassModal>
  );
}
