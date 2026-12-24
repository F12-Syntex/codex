"use client";

/** Turn a passage into an image: pick a paper, then copy it or save it as a PNG. */

import { useEffect, useRef, useState } from "react";
import { Check, Copy, Download } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { book } from "@/lib/book/bridge";
import { CARD_HEIGHT, CARD_STYLES, CARD_WIDTH, canvasPng, drawShareCard, type CardContent, type CardStyle } from "@/lib/notes/share-card";

const STYLE_OPTIONS = CARD_STYLES.map((s) => ({ value: s.id, label: s.label }));
const CARD_NOTE = "The passage is too long for one card, so it ends early.";

export function ShareCardModal({ content, onClose }: { content: CardContent | null; onClose: () => void }) {
  return (
    <GlassModal open={!!content} onClose={onClose} title="Share card" width={460} maxHeight="92vh">
      {content && <CardEditor content={content} />}
    </GlassModal>
  );
}

function CardEditor({ content }: { content: CardContent }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [style, setStyle] = useState<CardStyle>(content.color ? "marker" : "paper");
  const [state, setState] = useState<{ style: CardStyle; truncated: boolean } | null>(null);
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const ready = state?.style === style;

  useEffect(() => {
    const target = canvasRef.current;
    if (!target) return;
    let alive = true;
    // Draw off screen, then swap in: a slower earlier paper can't overwrite the chosen one.
    const buffer = document.createElement("canvas");
    drawShareCard(buffer, content, style).then(
      (truncated) => {
        if (!alive) return;
        target.width = CARD_WIDTH;
        target.height = CARD_HEIGHT;
        target.getContext("2d")?.drawImage(buffer, 0, 0);
        setState({ style, truncated });
      },
      () => alive && setMessage({ text: "This card couldn’t be drawn.", ok: false }),
    );
    return () => { alive = false; };
  }, [content, style]);

  const run = async (what: "copy" | "save") => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setMessage(null);
    try {
      const png = await canvasPng(canvas);
      if (what === "copy") {
        await book.copyCard(png);
        setMessage({ text: "Image copied", ok: true });
      } else {
        const r = await book.saveCard(png, `${content.bookTitle || "Quote"} – quote`);
        if (r.saved) setMessage({ text: "Image saved", ok: true });
      }
    } catch {
      setMessage({ text: what === "copy" ? "Couldn’t copy the image" : "Couldn’t save the image", ok: false });
    }
  };

  return (
    <>
      <GlassModal.Body className="flex flex-col items-center gap-4">
        <canvas
          ref={canvasRef}
          width={CARD_WIDTH}
          height={CARD_HEIGHT}
          role="img"
          aria-label={`Card with the passage from ${content.bookTitle}`}
          data-card-ready={ready || undefined}
          className="hairline h-[min(55vh,480px)] w-auto rounded-lg shadow-md"
        />
        <SegmentedControl value={style} onValueChange={setStyle} options={STYLE_OPTIONS} aria-label="Paper" />
        {state?.truncated && <p className="text-xs text-label-secondary">{CARD_NOTE}</p>}
      </GlassModal.Body>
      <GlassModal.Footer>
        <span role="status" className={`mr-auto inline-flex items-center gap-1.5 text-xs ${message && !message.ok ? "text-danger" : "text-label-secondary"}`}>
          {message?.ok && <Check className="size-3.5 text-success" strokeWidth={2.25} />}
          {message?.text}
        </span>
        <Button variant="secondary" disabled={!ready} onClick={() => void run("copy")}><Copy strokeWidth={1.75} />Copy image</Button>
        <Button disabled={!ready} onClick={() => void run("save")}><Download strokeWidth={1.75} />Save PNG…</Button>
      </GlassModal.Footer>
    </>
  );
}
