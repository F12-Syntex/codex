"use client";

/** Three lines of a book, set exactly as the reading settings say. Changes as they change. */

import { useReaderSettings } from "@/app/reader/hooks/useReaderSettings";

export function TextPreview() {
  const { settings: s } = useReaderSettings();
  const line = (gap: boolean) => ({
    marginTop: gap && s.paraIndent === "none" ? s.paraSpacing : 0,
    textIndent: s.paraIndent === "indent" ? "1.5em" : 0,
  });
  return (
    <figure
      aria-label="How your books will look"
      lang="en"
      className="overflow-hidden rounded-lg bg-surface px-6 py-5 text-label"
      style={{
        fontFamily: s.fontFamily,
        fontSize: s.fontSize,
        lineHeight: s.lineHeight,
        letterSpacing: `${s.letterSpacing}em`,
        wordSpacing: `${s.wordSpacing}em`,
        textAlign: s.textAlign,
        hyphens: s.hyphenate ? "auto" : "manual",
      }}
    >
      <p style={line(false)}>“Who are <em>you</em>?” said the Caterpillar.</p>
      <p style={line(true)}>“What do you mean by that?” said the Caterpillar sternly. “Explain yourself!”</p>
      <p style={line(true)}>“I don’t see,” said the Caterpillar.</p>
    </figure>
  );
}
