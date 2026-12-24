"use client";

/** This copy of Codex: its version, updates, files and source. */

import { ArrowRight, ExternalLink } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { navigate } from "@/lib/shell/nav";
import { useUpdates, type UpdateState } from "@/lib/use-updates";
import { APP_VERSION } from "@/lib/version";

function describe(s: UpdateState): string {
  switch (s.status) {
    case "checking": return "Checking for updates";
    case "current": return "You have the newest version";
    case "downloading": return `Downloading ${s.version ?? "the update"}${s.percent === undefined ? "" : `, ${s.percent}%`}`;
    case "ready": return `${s.version ?? "The update"} is ready. It installs when you restart`;
    case "failed": return s.message;
    default: return "New versions download by themselves";
  }
}

export function AboutGroup() {
  const { state, check, install } = useUpdates();
  return (
    <ListGroup title="Codex">
      <ListRow label={`Version ${APP_VERSION}`} description={<span role="status">{describe(state)}</span>}>
        {state.status === "ready" ? <Button size="sm" onClick={install}>Restart now</Button>
          : <Button size="sm" variant="secondary" disabled={state.status === "checking" || state.status === "downloading"} onClick={check}>Check for updates</Button>}
      </ListRow>
      <ListRow label="What's new" description="Every version and what changed in it" onClick={() => navigate({ view: "changelog" })}>
        <ArrowRight className="size-4 text-label-secondary" />
      </ListRow>
      <ListRow label="Watched folders" description="On the Organise page, under Import" onClick={() => navigate({ view: "organise", tab: "import" })}>
        <ArrowRight className="size-4 text-label-secondary" />
      </ListRow>
      <ListRow label="Backup" description="Save your library and notes, or bring them back" onClick={() => navigate({ view: "organise", tab: "backup" })}>
        <ArrowRight className="size-4 text-label-secondary" />
      </ListRow>
      <ListRow label="Source code" description="github.com/F12-Syntex/codex" onClick={() => window.open("https://github.com/F12-Syntex/codex", "_blank")}>
        <ExternalLink className="size-4 text-label-secondary" />
      </ListRow>
    </ListGroup>
  );
}
