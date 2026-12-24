"use client";

/** Welcome — shown once, on an empty library: what Codex does, and the two things to set up. */

import * as React from "react";
import { BookOpen, ExternalLink, Loader2, MessageCircleQuestion, Plus, UsersRound } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { GlassModal } from "@/components/ui/glass-modal";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { SecureInput } from "@/components/ui/secure-input";
import { EveryBookGroup } from "@/components/settings/every-book-group";
import { useAISettings } from "@/lib/ai/useAISettings";
import { useFlag } from "@/lib/companion/prefs";

const WELCOME_SEEN = "welcome-seen";

const POINTS = [
  { Icon: BookOpen, title: "Read anything you own", body: "EPUB, PDF, Kindle and text files, and CBZ or CBR comics. Nothing leaves this computer unless you turn on AI features." },
  { Icon: UsersRound, title: "Never lose the thread", body: "A wiki of people, places and events grows as you read, and never shows what you haven’t reached." },
  { Icon: MessageCircleQuestion, title: "Ask while you read", body: "Select any text to look it up, translate it, or ask what just happened." },
];

export function Welcome({ onImport }: { onImport: () => void }) {
  const [seen, setSeen] = useFlag(WELCOME_SEEN, false);
  const { settings, setKey, update, error } = useAISettings();
  const [draft, setDraft] = React.useState("");
  const [revealed, setRevealed] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const close = () => setSeen(true);

  const save = async () => {
    setSaving(true);
    if (await setKey(draft.trim())) setDraft("");
    setSaving(false);
  };

  return (
    <GlassModal open={seen === false} onClose={close} title="Welcome to Codex" width={560}>
      <GlassModal.Body className="space-y-6">
        <ul className="space-y-4">
          {POINTS.map(({ Icon, title, body }) => (
            <li key={title} className="flex gap-3">
              <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-brand" strokeWidth={1.75} />
              <div>
                <p className="text-headline text-label">{title}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-label-secondary">{body}</p>
              </div>
            </li>
          ))}
        </ul>
        {settings && !settings.hasKey && (
          <ListGroup title="AI features" footer={error ?? "Optional. The key is encrypted on this computer, and you can add it later in Settings."}>
            <ListRow label="OpenRouter key" description="The wiki, translation and questions need one">
              <SecureInput
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && draft.trim()) void save(); }}
                placeholder="sk-or-…"
                revealed={revealed}
                onRevealedChange={setRevealed}
                containerClassName="w-44"
                aria-label="OpenRouter API key"
              />
              {draft.trim() ? (
                <Button size="sm" onClick={save} disabled={saving} className="w-20">
                  {saving ? <Loader2 className="size-3.5 animate-spin" /> : "Save"}
                </Button>
              ) : (
                <Button size="sm" variant="secondary" className="w-20" onClick={() => window.open("https://openrouter.ai/keys", "_blank")}>
                  <ExternalLink strokeWidth={1.75} />
                  Get one
                </Button>
              )}
            </ListRow>
          </ListGroup>
        )}
        {settings?.hasKey && <EveryBookGroup settings={settings} update={update} only={["knowledge", "formatting", "recapOnReopen"]} />}
      </GlassModal.Body>
      <GlassModal.Footer>
        <Button variant="secondary" onClick={close}>Look around</Button>
        <Button onClick={() => { close(); onImport(); }}>
          <Plus strokeWidth={2.25} />
          Import books
        </Button>
      </GlassModal.Footer>
    </GlassModal>
  );
}
