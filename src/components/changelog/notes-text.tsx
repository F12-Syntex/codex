/** Release notes: the little Markdown they use (headings, lists, bold) as plain text styles. */

import * as React from "react";

const bold = (text: string) =>
  text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i} className="font-semibold text-label">{part.slice(2, -2)}</strong> : part);

export function NotesText({ text }: { text: string }) {
  return (
    <div className="max-w-2xl text-base text-label-secondary">
      {text.split("\n").map((line, i) => {
        const heading = line.match(/^#{1,4}\s+(.*)/);
        const item = line.match(/^\s*[-*]\s+(.*)/);
        if (!line.trim()) return <div key={i} className="h-2" />;
        if (heading) return <p key={i} className="text-section mt-3 mb-1 text-label">{heading[1]}</p>;
        if (item) return <p key={i} className="py-0.5 pl-4 -indent-4 before:mr-2.5 before:content-['•']">{bold(item[1])}</p>;
        return <p key={i}>{bold(line)}</p>;
      })}
    </div>
  );
}
