"use client";

/** The passage as a picture: choose a paper, then save or copy it. */

import * as React from "react";
import { Button } from "@/components/ui/button";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { book } from "@/lib/book/bridge";
import { CARD_HEIGHT, CARD_STYLES, CARD_WIDTH, canvasPng, drawShareCard, type CardContent, type CardStyle } from "@/lib/notes/share-card";

const PAPERS = CARD_STYLES.map((s) => ({ value: s.id, label: s.label }));

export function ShareCard({ content }: { content: CardContent }) {
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [style, setStyle] = React.useState<CardStyle>(CARD_STYLES[0].id);
  const [drawn, setDrawn] = React.useState<{ truncated: boolean } | null>(null);
  const [message, setMessage] = React.useState("");
  const { text, bookTitle, author, color } = content;

  React.useEffect(() => {
    let alive = true;
    // Draw off screen, then swap in: a slower earlier paper can't overwrite the chosen one.
    const buffer = document.createElement("canvas");
    drawShareCard(buffer, { text, bookTitle, author, ...(color ? { color } : {}) }, style).then((truncated) => {
      const target = canvasRef.current;
      if (!alive || !target) return;
      target.width = buffer.width;
      target.height = buffer.height;
      target.getContext("2d")?.drawImage(buffer, 0, 0);
      setMessage("");
      setDrawn({ truncated });
    }, () => alive && setMessage("This card couldn't be drawn."));
    return () => { alive = false; };
  }, [text, bookTitle, author, color, style]);

  const run = async (what: "copy" | "save") => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setMessage("");
    try {
      const png = await canvasPng(canvas);
      if (what === "copy") {
        await book.copyCard(png);
        setMessage("Picture copied");
      } else if ((await book.saveCard(png, `${bookTitle || "Quote"} – quote`)).saved) {
        setMessage("Picture saved");
      }
    } catch {
      setMessage(what === "copy" ? "Couldn't copy the picture" : "Couldn't save the picture");
    }
  };

  return (
    <div>
      <canvas
        ref={canvasRef}
        width={CARD_WIDTH}
        height={CARD_HEIGHT}
        role="img"
        aria-label={`Card with a passage from ${bookTitle}`}
        className="hairline block h-auto w-full rounded-lg"
      />
      <SegmentedControl fill className="mt-3" aria-label="Paper" value={style} onValueChange={setStyle} options={PAPERS} />
      <div className="mt-2.5 grid grid-cols-[1fr_auto] gap-2">
        <Button variant="secondary" disabled={!drawn} onClick={() => void run("save")}>Save as a picture</Button>
        <Button variant="secondary" disabled={!drawn} onClick={() => void run("copy")}>Copy</Button>
      </div>
      <p role="status" className="mt-2 text-xs text-label-secondary empty:hidden">
        {message || (drawn?.truncated ? "The passage is too long for one card, so it ends early." : "")}
      </p>
    </div>
  );
}
