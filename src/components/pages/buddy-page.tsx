"use client";

import { Page, PageHeader } from "@/components/shell/page";
import type { MockItem } from "@/lib/mock-data";

export function BuddyPage(_props: { item: MockItem | null; threadId?: string }) {
  return <Page><PageHeader title="Buddy" /></Page>;
}
