"use client";

import { FilePlus } from "@/components/icons";
import { useLibrary } from "@/components/shell/library-context";

/** The wide row that opens the file dialog. Dropping works anywhere in the window. */
export function AddBooksRow() {
  const { importFiles } = useLibrary();
  return (
    <button
      type="button"
      onClick={importFiles}
      className="focus-ring flex min-h-21.5 w-full items-center gap-5 rounded-xl bg-fill-secondary px-6 py-4 text-left transition-colors duration-150 hover:bg-fill"
    >
      <FilePlus className="size-6 shrink-0 text-brand" />
      <span>
        <span className="block text-headline text-label">Choose books, or drop them here</span>
        <span className="block text-xs text-label-secondary">They stay on this computer. EPUB, PDF, MOBI, AZW3, FB2, TXT and HTML, or a whole folder.</span>
      </span>
    </button>
  );
}
