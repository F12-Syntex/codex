"use client";

import { Page, PageHeader } from "@/components/shell/page";
import { useLibrary } from "@/components/shell/library-context";
import { Button } from "@/components/ui/button";
import type { MockItem } from "@/lib/mock-data";

export function BookPage({ item }: { item: MockItem }) {
  const { read } = useLibrary();
  return (
    <Page>
      <PageHeader title={item.title} note={item.author}>
        <Button onClick={() => read(item)}>Read</Button>
      </PageHeader>
    </Page>
  );
}
