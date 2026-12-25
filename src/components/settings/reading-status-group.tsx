"use client";

/** Let Codex move books between shelves as they are opened and finished. */

import { AUTO_STATUS_KEY } from "@shared/library/reading-status";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { Switch } from "@/components/ui/switch";
import { useFlag } from "@/lib/companion/prefs";

export function ReadingStatusGroup() {
  const [on, setOn] = useFlag(AUTO_STATUS_KEY, true);
  return (
    <ListGroup title="Shelves" footer="If you take a book off Reading yourself, opening it won’t put it back.">
      <ListRow label="Move books as I read" description="Opening a book puts it on Reading, the last page on Finished">
        <Switch aria-label="Move books as I read" checked={on ?? true} onCheckedChange={setOn} />
      </ListRow>
    </ListGroup>
  );
}
