"use client";

import { Page, PageHeader } from "@/components/shell/page";

export function NotebookPage(_props: { book?: string; tab?: string }) {
  return <Page><PageHeader title="Notebook" /></Page>;
}
