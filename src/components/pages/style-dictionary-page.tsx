"use client";

import { Page, PageHeader } from "@/components/shell/page";
import type { MockItem } from "@/lib/mock-data";

export function StyleDictionaryPage(_props: { item: MockItem | null }) {
  return <Page><PageHeader title="Styles in this book" /></Page>;
}
