"use client";

/** The page a route shows. Heavy pages load when first opened. */

import * as React from "react";
import dynamic from "next/dynamic";
import { useLibrary } from "@/components/shell/library-context";
import type { ViewMode } from "@/components/content/content-toolbar";
import { ChooseBook } from "@/components/pages/choose-book";
import { ShelfPage } from "@/components/pages/shelf-page";
import { UpNextPanel } from "@/components/shell/up-next-panel";
import type { LibraryData } from "@/lib/mock-data";
import { isLibraryView, navigate, type Route } from "@/lib/shell/nav";
import { useShellFlag } from "@/lib/shell/ui-state";

const BookPage = dynamic(() => import("@/components/pages/book-page").then((m) => m.BookPage));
const SearchPage = dynamic(() => import("@/components/pages/library-search-page").then((m) => m.LibrarySearchPage));
const BuddyPage = dynamic(() => import("@/components/pages/buddy-page").then((m) => m.BuddyPage));
const WikiPage = dynamic(() => import("@/components/pages/wiki-page").then((m) => m.WikiPage));
const NotebookPage = dynamic(() => import("@/components/pages/notebook-page").then((m) => m.NotebookPage));
const StyleDictionaryPage = dynamic(() => import("@/components/pages/style-dictionary-page").then((m) => m.StyleDictionaryPage));
const StatsPage = dynamic(() => import("@/components/pages/stats-page").then((m) => m.StatsPage));
const OrganisePage = dynamic(() => import("@/components/pages/organise-page").then((m) => m.OrganisePage));
const SettingsPage = dynamic(() => import("@/components/pages/settings-page").then((m) => m.SettingsPage));
const ChangelogPage = dynamic(() => import("@/components/pages/changelog-page").then((m) => m.ChangelogPage));
const InstallerPage = dynamic(() => import("@/components/pages/installer-page").then((m) => m.InstallerPage));

export interface PagesProps {
  route: Route;
  data: LibraryData;
  viewMode: ViewMode;
  onViewModeChange: (m: ViewMode) => void;
  textQuery: string;
  onTextQueryChange: (q: string) => void;
}

function View({ route, data, viewMode, onViewModeChange, textQuery, onTextQueryChange }: PagesProps) {
  const { byPath, current } = useLibrary();
  // Pages about one book: the one asked for, else the one being read.
  const about = (route.book ? byPath.get(route.book) : undefined) ?? current;
  switch (route.view) {
    case "book": return about ? <BookPage key={about.filePath} item={about} />
      : <ChooseBook title="Your book" note="Open a book to see its chapters, your place in it and what you marked." onPick={(b) => navigate({ view: "book", book: b.filePath }, { replace: true })} />;
    case "text-search": return <SearchPage query={textQuery} onQueryChange={onTextQueryChange} />;
    case "buddy": return <BuddyPage key={about?.filePath} item={about} threadId={route.threadId} />;
    case "wiki": return <WikiPage key={about?.filePath} item={about} entryId={route.entryId} tab={route.tab} />;
    case "notebook": return <NotebookPage book={route.book} tab={route.tab} />;
    case "style-dictionary": return <StyleDictionaryPage key={about?.filePath} item={about} />;
    case "stats": return <StatsPage />;
    case "organise": return <OrganisePage tab={route.tab} />;
    case "settings": return <SettingsPage tab={route.tab} />;
    case "changelog": return <ChangelogPage />;
    case "installer": return <InstallerPage />;
    default: return <ShelfPage key={`${route.view}:${route.collectionId ?? ""}:${route.kind ?? ""}`} route={route} data={data} viewMode={viewMode} onViewModeChange={onViewModeChange} />;
  }
}

export function Pages(props: PagesProps) {
  const panel = useShellFlag("panel");
  const withPanel = panel && (isLibraryView(props.route.view) || props.route.view === "book");
  return (
    <div className="flex min-w-0 flex-1">
      <main className="relative flex min-w-0 flex-1 flex-col"><View {...props} /></main>
      {withPanel && <UpNextPanel />}
    </div>
  );
}
