"use client";

import { Page, PageHeader } from "@/components/shell/page";
import type { MockItem } from "@/lib/mock-data";

export function WikiPage(_props: { item: MockItem | null; entryId?: string }) {
  return <Page><PageHeader title="Story wiki" /></Page>;
}
