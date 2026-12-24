"use client";

/** Which model does which job, and how many requests go out at once. */

import { useMemo } from "react";
import { DEFAULT_MODELS, MODEL_ROLE_INFO } from "@shared/ai/models";
import { MODEL_ROLES, type ModelRole, type PublicAISettings } from "@shared/ai/types";
import { RotateCcw } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { ListGroup, ListRow } from "@/components/ui/list-group";
import { ModelCombobox } from "@/components/ui/model-combobox";
import { NumberStepper } from "@/components/ui/number-stepper";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAIModels, type useAISettings } from "@/lib/ai/useAISettings";

export function ModelsGroup({ settings, update }: { settings: PublicAISettings; update: ReturnType<typeof useAISettings>["update"] }) {
  const { models } = useAIModels();
  const known = useMemo(() => new Set(models.map((m) => m.id)), [models]);
  // A ":free" or ":nitro" ending is a variant of a listed model.
  const isGone = (id: string) => models.length > 0 && !known.has(id) && !known.has(id.replace(/:[a-z]+$/, ""));
  const set = (role: ModelRole, model: string) => void update({ models: { ...settings.models, [role]: model } });

  return (
    <ListGroup title="Models" footer="One request is always kept free for what you ask for yourself, like a definition.">
      {MODEL_ROLES.map((role) => {
        const { label, description } = MODEL_ROLE_INFO[role];
        const value = settings.models[role];
        const gone = isGone(value);
        return (
          <ListRow key={role} label={label} description={gone ? <span className="text-danger">OpenRouter no longer offers this model. Pick another.</span> : description}>
            {value !== DEFAULT_MODELS[role] && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button variant="ghost" size="icon-sm" onClick={() => set(role, DEFAULT_MODELS[role])} aria-label={`Go back to the usual model for ${label}`}>
                    <RotateCcw />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>Go back to the usual model</TooltipContent>
              </Tooltip>
            )}
            <ModelCombobox label={label} value={value} onChange={(m) => set(role, m)} placeholder={DEFAULT_MODELS[role]} models={models} />
          </ListRow>
        );
      })}
      <ListRow label="Requests at once">
        <NumberStepper label="Requests at once" value={settings.concurrency} min={1} max={12} onValueChange={(v) => void update({ concurrency: v })} />
      </ListRow>
      <ListRow label="Requests a minute" description="Lower this if OpenRouter keeps asking Codex to slow down">
        <NumberStepper label="Requests a minute" value={settings.requestsPerMinute} min={5} max={600} step={5} onValueChange={(v) => void update({ requestsPerMinute: v })} />
      </ListRow>
    </ListGroup>
  );
}
