"use client";

/** Settings › Library: let Codex move books between shelves as they are opened and finished. */

import * as React from "react";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { Switch } from "@/components/ui/switch";
import { AUTO_STATUS_KEY } from "@shared/library/reading-status";

export function ReadingStatusGroup() {
  const [on, setOn] = React.useState(true);
  React.useEffect(() => {
    window.electronAPI?.getSetting?.(AUTO_STATUS_KEY).then((v) => setOn(v !== "false"));
  }, []);
  return (
    <ListGroup title="Reading Status" footer="If you take a book off Reading yourself, opening it won’t put it back.">
      <ListRow
        label="Update shelves while I read"
        description="Opening a book moves it to Reading. Reaching the end moves it to Finished."
      >
        <Switch
          aria-label="Update shelves while I read"
          checked={on}
          onCheckedChange={(v) => {
            setOn(v);
            window.electronAPI?.setSetting(AUTO_STATUS_KEY, String(v));
          }}
        />
      </ListRow>
    </ListGroup>
  );
}
