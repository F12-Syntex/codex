/** A collection's rules in a sentence, for cards and hints. */

import { RULE_FIELDS, ruleNeedsValue, ruleOpLabel, type Collection, type CollectionRule, type RuleField } from "@shared/library/collections";

/** What the interface calls a field; genres are "kinds" everywhere in the library. */
export const fieldLabel = (f: RuleField): string => ({ genre: "Kind", format: "File type" } as Partial<Record<RuleField, string>>)[f] ?? RULE_FIELDS[f].label;

const CHOICE_LABEL: Record<string, string> = { library: "Bookshelf", "read-later": "Read later", dropped: "Did not finish" };

/** What a rule can be set to, in the interface's words. Picture formats aren't offered. */
export const fieldChoices = (f: RuleField) =>
  (RULE_FIELDS[f].choices ?? []).filter((c) => c.value !== "CBZ" && c.value !== "CBR").map((c) => ({ value: c.value, label: CHOICE_LABEL[c.value] ?? c.label }));

function valueLabel({ field, value }: CollectionRule): string {
  const spec = RULE_FIELDS[field];
  switch (spec.input) {
    case "stars": return `${value} stars`;
    case "percent": return `${value}%`;
    case "days": return `${value} days`;
    case "choice": return fieldChoices(field).find((c) => c.value === value)?.label ?? String(value);
    default: return String(value ?? "");
  }
}

export function describeRules(c: Pick<Collection, "rules" | "match">): string {
  return c.rules
    .map((r) => [fieldLabel(r.field), ruleOpLabel(r.op), ruleNeedsValue(r.op) ? valueLabel(r) : ""].filter(Boolean).join(" "))
    .map((s, i) => (i === 0 ? s : s.charAt(0).toLowerCase() + s.slice(1)))
    .join(c.match === "any" ? ", or " : ", and ");
}
