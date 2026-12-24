"use client";

/** Style dictionary: how AI formatting draws each recurring thing, and a way to change it. */

import * as React from "react";
import { categoryLabel } from "@/app/style-dictionary/components/categories";
import { StyleRule } from "@/app/style-dictionary/components/style-rule";
import { useStyleDictionary } from "@/app/style-dictionary/components/useStyleDictionary";
import { BookPicker } from "@/components/pages/book-picker";
import { ChooseBook } from "@/components/pages/choose-book";
import { useLibrary } from "@/components/shell/library-context";
import { Page, PageHeader, PanelHeading, PanelRow, SidePanel } from "@/components/shell/page";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { SearchField } from "@/components/ui/search-field";
import { AI_FORMATTING_STYLES } from "@/lib/ai-formatting-css";
import type { MockItem } from "@/lib/mock-data";
import { navigate } from "@/lib/shell/nav";
import { plural } from "@/lib/stats/format";
import { useTheme } from "@/lib/use-app-theme";

const TITLE = "Style dictionary";
const show = (b: MockItem) => navigate({ view: "style-dictionary", book: b.filePath }, { replace: true });

export function StyleDictionaryPage({ item }: { item: MockItem | null }) {
  if (!item) {
    return <ChooseBook title={TITLE} note="How dialogue, status windows and system messages look in a book you had formatted." onPick={show} />;
  }
  return <BookStyles item={item} />;
}

function Empty({ item }: { item: MockItem }) {
  const { read } = useLibrary();
  return (
    <div className="max-w-lg">
      <p className="text-lg text-label">No styles yet.</p>
      <p className="mt-2 text-base text-label-secondary">
        Turn on Formatting in this book&apos;s AI tools. As chapters are formatted, Codex remembers how dialogue, status windows and
        system messages should look, so every chapter matches. You can change any of them here.
      </p>
      <Button className="mt-5" onClick={() => read(item)}>Open the book</Button>
    </div>
  );
}

function BookStyles({ item }: { item: MockItem }) {
  const { dictionary, state, busy, error, redo } = useStyleDictionary(item.filePath);
  const { appearance } = useTheme();
  const [query, setQuery] = React.useState("");
  const [category, setCategory] = React.useState<string | null>(null);

  const rules = React.useMemo(() => dictionary?.rules ?? [], [dictionary]);
  const categories = [...new Set(rules.map((r) => r.category))];
  const q = query.trim().toLowerCase();
  const shown = rules.filter((r) =>
    (!category || r.category === category) && (!q || r.pattern.toLowerCase().includes(q) || r.component.toLowerCase().includes(q)));
  const updated = dictionary?.updatedAt ? Date.parse(dictionary.updatedAt) : NaN;
  const count = (id: string) => rules.filter((r) => r.category === id).length;

  const panel = (
    <SidePanel label="Kinds of style">
      <div className="flex flex-col gap-2 p-4 pb-2">
        <BookPicker value={item.filePath} onPick={show} className="w-full max-w-none justify-between" />
        {rules.length > 0 && <SearchField value={query} onChange={setQuery} placeholder="Find a style" />}
      </div>
      {rules.length > 0 && (
        <ScrollArea className="min-h-0 flex-1">
          <div className="px-2 pb-4">
            <PanelHeading>Kinds</PanelHeading>
            <PanelRow title="Everything" end={rules.length} current={!category} onClick={() => setCategory(null)} />
            {categories.map((c) => <PanelRow key={c} title={categoryLabel(c)} end={count(c)} current={category === c} onClick={() => setCategory(c)} />)}
          </div>
        </ScrollArea>
      )}
    </SidePanel>
  );

  const note = rules.length === 0 ? item.title
    : `${plural(rules.length, "style")} learned from ${item.title}${isNaN(updated) ? "" : `, last changed ${new Date(updated).toLocaleDateString(undefined, { day: "numeric", month: "long" })}`}`;

  return (
    <Page panel={panel}>
      <style>{AI_FORMATTING_STYLES}</style>
      <PageHeader title={TITLE} note={note} />
      {state === "loading" && <p role="status" className="text-base text-label-secondary">Loading</p>}
      {state === "failed" && <p role="alert" className="text-base text-label-secondary">Couldn&apos;t load the styles. Open this page again in a moment.</p>}
      {state === "ready" && rules.length === 0 && <Empty item={item} />}
      {rules.length > 0 && shown.length === 0 && <p className="text-base text-label-secondary">Nothing matches.</p>}
      {categories.filter((c) => shown.some((r) => r.category === c)).map((c) => (
        <section key={c} className="mb-8 max-w-3xl">
          <h2 className="text-title text-label">{categoryLabel(c)}</h2>
          <ul>
            {shown.filter((r) => r.category === c).map((r) => (
              <StyleRule
                key={r.id}
                rule={r}
                appearance={appearance}
                busy={busy === r.component}
                disabled={!!busy && busy !== r.component}
                error={error?.component === r.component ? error.message : undefined}
                onRedo={(instruction) => void redo(r.component, instruction)}
              />
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}
