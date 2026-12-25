"use client";

/** The OpenRouter key: enter, test or remove it, and what is wrong when AI has stopped. */

import * as React from "react";
import type { AIHealthState } from "@shared/ai/types";
import { AlertTriangle, ExternalLink } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { SecureInput } from "@/components/ui/secure-input";
import type { useAISettings } from "@/lib/ai/useAISettings";
import { cn } from "@/lib/utils";

const TROUBLE: Record<Exclude<AIHealthState, "ok" | "no_key">, { title: string; body: string }> = {
  auth_failed: { title: "Your key was rejected", body: "AI is paused until you enter a key that works." },
  rate_limited: { title: "OpenRouter asked Codex to slow down", body: "Requests go on by themselves." },
  offline: { title: "Can't reach OpenRouter", body: "Check your connection. Codex keeps trying." },
};

/** Seconds until `at`, counting down; null when there is nothing to wait for. */
function useCountdown(at: number | undefined): number | null {
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    if (!at) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const every = setInterval(tick, 1000);
    return () => { clearTimeout(first); clearInterval(every); };
  }, [at]);
  return at && now ? Math.max(0, Math.ceil((at - now) / 1000)) : null;
}

export function KeyGroup({ ai }: { ai: ReturnType<typeof useAISettings> }) {
  const { settings, health, retryAt, healthMessage, setKey, testKey } = ai;
  const [draft, setDraft] = React.useState("");
  const [revealed, setRevealed] = React.useState(false);
  const [busy, setBusy] = React.useState<"save" | "test" | null>(null);
  const [test, setTest] = React.useState<{ ok: boolean; error?: string } | null>(null);
  const wait = useCountdown(health === "rate_limited" ? retryAt : undefined);
  if (!settings) return null;

  const save = async () => {
    setBusy("save");
    setTest(null);
    if (await setKey(draft.trim())) {
      setDraft("");
      setRevealed(false);
    }
    setBusy(null);
  };
  const run = async () => {
    setBusy("test");
    setTest(await testKey());
    setBusy(null);
  };

  const works = test ? test.ok : settings.keyHealth === "ok" ? true : settings.keyHealth === "invalid" ? false : null;
  const state = busy === "test" ? "Asking OpenRouter"
    : works === true ? "Your key works"
    : works === false ? test?.error ?? "Your key was rejected"
    : "Not tested yet";
  const trouble = health === "ok" || health === "no_key" ? null : TROUBLE[health];
  const more = health === "auth_failed" && healthMessage ? ` (${healthMessage})`
    : wait === null ? "" : wait === 0 ? " Starting again now." : ` ${wait < 90 ? `${wait} seconds` : `${Math.round(wait / 60)} minutes`} left.`;

  return (
    <ListGroup title="OpenRouter key" footer="Your key is encrypted on this computer and only ever sent to OpenRouter.">
      {trouble && <ListRow icon={<AlertTriangle />} iconTint={health === "auth_failed" ? "red" : "orange"} label={trouble.title} description={`${trouble.body}${more}`} />}
      <ListRow label="Key" description={settings.hasKey ? "Saved. Enter a new one to replace it" : "Every AI feature needs one"}>
        <SecureInput
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) void save(); }}
          placeholder={settings.hasKey ? "••••••••••••" : "sk-or-…"}
          revealed={revealed}
          onRevealedChange={setRevealed}
          containerClassName="w-44"
          aria-label="OpenRouter key"
        />
        {draft.trim() ? <Button size="sm" onClick={save} disabled={busy !== null}>{busy === "save" ? "Saving" : "Save"}</Button>
          : settings.hasKey && <Button size="sm" variant="secondary" onClick={() => { setTest(null); void setKey(""); }}>Remove</Button>}
      </ListRow>
      {settings.hasKey ? (
        <ListRow label="Test the key" description={<span role="status" className={cn(works === true && "text-success", works === false && "text-danger")}>{state}</span>}>
          <Button size="sm" variant="secondary" onClick={run} disabled={busy !== null}>{busy === "test" ? "Testing" : "Test"}</Button>
        </ListRow>
      ) : (
        <ListRow label="Get a key" description="openrouter.ai/keys" onClick={() => window.open("https://openrouter.ai/keys", "_blank")}>
          <ExternalLink className="size-4 text-label-secondary" />
        </ListRow>
      )}
    </ListGroup>
  );
}
