/**
 * Game elements: the vocabulary of LitRPG and progression novels. PURE data and small matchers.
 * To teach the reader a new stat, skill field or rarity word, add it here.
 */

export type LabelGroup = "vital" | "attr" | "ident" | "skill" | "item" | "quest";

const words = (s: string) => s.split(",").map((w) => w.trim()).filter(Boolean);

const LABELS: Record<LabelGroup, string[]> = {
  vital: words("hp, health, health points, hit points, life, mp, mana, mana points, sp, stamina, stamina points, xp, exp, experience, experience points, qi, ki, energy, shield, fatigue, sanity, aura, essence, progress, durability"),
  attr: words("strength, str, agility, agi, dexterity, dex, vitality, vit, constitution, con, endurance, end, intelligence, int, intellect, wisdom, wis, charisma, cha, luck, luk, lck, perception, per, sense, willpower, will, toughness, spirit, spi, magic, mag, magic power, mana power, arcane power, attack, atk, attack power, defense, defence, def, magic defense, magic attack, speed, spd, attack speed, movement speed, resistance, magic resistance, fire resistance, cold resistance, poison resistance, accuracy, evasion, dodge, critical, critical rate, critical chance, critical damage, crit, crit chance, crit rate, physical damage, magic damage, physical attack, physical defense, physical damage reduction, magic damage reduction, body, mind, soul, focus, leadership, health regeneration, mana regeneration, stamina regeneration, health regen, mana regen, stamina regen, armor, armour, dps"),
  ident: words("name, race, class, subclass, sub-class, job, occupation, profession, title, titles, level, lv, lvl, rank, grade, tier, age, gender, sex, species, bloodline, affiliation, alignment, guild, faction, clan, sect, path, realm, cultivation, cultivation base, cultivation realm, stage, status, condition, stat points, free points, attribute points, skill points, available points, unspent points, unallocated points, unassigned points, points, remaining points, ability points, skills, abilities, talents, talent, traits, trait, perks, gold, coins, currency, blessings, records, equipment, attributes, stats, statistics, character level, class level, race level"),
  skill: words("cost, mana cost, stamina cost, mp cost, mana consumption, cooldown, cool down, cast time, casting time, duration, range, area, area of effect, effect, effects, skill level, skill rank, proficiency, mastery, activation, activation cost, skill type, passive, active, passive effect, active effect, prerequisite, prerequisites, uses, charges, next level, next rank"),
  item: words("rarity, quality, damage, weight, item class, item type, item level, item rank, category, slot, slots, requirement, requirements, required level, level requirement, restrictions, restriction, set bonus, bonus, bonuses, enchantment, enchantments, acquisition difficulty, quantity, value, price, equip effect, use effect, crafted by, material, materials"),
  quest: words("quest, mission, objective, objectives, main objective, optional objective, bonus objective, goal, goals, reward, rewards, completion reward, completion rewards, bonus reward, time limit, time remaining, time left, remaining time, failure, failure penalty, penalty, penalty for failure, on failure, difficulty, clear condition, clear conditions, victory condition, defeat condition, completion conditions, quest type, quest rank, quest giver, recommended level"),
};

const LABEL_GROUP = new Map<string, LabelGroup>();
for (const g of ["quest", "item", "skill", "ident", "attr", "vital"] as LabelGroup[]) for (const w of LABELS[g]) LABEL_GROUP.set(w, g);

/** Labels no other kind of book uses: enough on their own to say "this is a game screen". */
const TELLING = new Set(words(
  "hp, health points, hit points, mp, mana, mana points, xp, exp, experience points, stamina points, str, agi, dex, vit, luk, lck, atk, attack power, magic power, mana power, level, lv, lvl, item level, skill level, character level, class level, race level, required level, level requirement, stat points, free points, attribute points, skill points, unspent points, unallocated points, unassigned points, ability points, mana cost, stamina cost, mp cost, mana consumption, cooldown, item class, item type, rarity, durability, equip effect, passive effect, active effect, failure penalty, completion reward, completion rewards, quest type, quest rank, quest giver, crit chance, crit rate, critical rate, mana regeneration, health regeneration, stamina regeneration, mana regen, health regen, cultivation base, cultivation realm, physical damage reduction, magic damage reduction, magic defense, magic resistance, dps",
));

/** Attributes that tell when a number follows ("Strength: 12"). */
const TELLING_WITH_NUMBER = new Set(words("strength, agility, dexterity, vitality, constitution, endurance, intelligence, wisdom, charisma, perception, willpower, luck, stamina, health, experience, qi, defense, defence"));

/** Sections of a status screen or quest box that hold a list rather than a value. */
const SECTION_LABELS = new Set(words(
  "skills, skill, abilities, titles, title, traits, talents, perks, attributes, stats, statistics, equipment, inventory, objectives, objective, rewards, reward, effects, requirements, bonuses, status effects, buffs, debuffs, active skills, passive skills, class skills, profession skills, general skills, race skills, spells, passives, blessings, conditions, resistances, techniques, achievements, items, penalties",
));

export function normalizeLabel(s: string): string {
  return s.toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, " ").replace(/[*_•·:：.]/g, " ").replace(/\s+/g, " ").trim()
    .replace(/^(?:max|maximum|total|current|base|bonus|your)\s+(?=\S)/, "");
}

export function labelGroup(label: string): LabelGroup | null {
  return LABEL_GROUP.get(normalizeLabel(label)) ?? null;
}

export function isTelling(label: string, value: string): boolean {
  const l = normalizeLabel(label);
  return TELLING.has(l) || (TELLING_WITH_NUMBER.has(l) && /^[+\-−]?\d/.test(value.trim()));
}

export const isSection = (label: string) => SECTION_LABELS.has(normalizeLabel(label));

/** Pools drawn as a bar when the value is a fraction or a percentage. */
export function barKind(label: string): "hp" | "mp" | "sp" | "xp" | "plain" | null {
  const l = normalizeLabel(label);
  if (/^(hp|health|health points|hit points|life)$/.test(l)) return "hp";
  if (/^(mp|mana|mana points|qi|ki|aura|essence|energy|shield)$/.test(l)) return "mp";
  if (/^(sp|stamina|stamina points)$/.test(l)) return "sp";
  if (/^(xp|exp|experience|experience points|proficiency|mastery|next level|next rank)$/.test(l)) return "xp";
  if (/^(progress|durability|sanity|fatigue)$/.test(l)) return "plain";
  return null;
}

// ── Rarity and rank ─────────────────────────────────────────────────────────

export type Tier = "common" | "uncommon" | "rare" | "epic" | "legendary" | "mythic";

const TIERS: Record<Tier, string[]> = {
  common: words("common, basic, normal, inferior, poor, trash, crude, low, lesser, mundane, f, e"),
  uncommon: words("uncommon, superior, magic, fine, advanced, d, c"),
  rare: words("rare, elite, exceptional, b"),
  epic: words("epic, heroic, unique, arcane, a"),
  legendary: words("legendary, ancient, artifact, s"),
  mythic: words("mythic, mythical, divine, godly, transcendent, celestial, immortal, primordial, ss, sss, ex"),
};
const TIER_OF = new Map<string, Tier>();
for (const t of Object.keys(TIERS) as Tier[]) for (const w of TIERS[t]) TIER_OF.set(w, t);

const GRADE_RE = /^(sss|ss|s|a|b|c|d|e|f|ex)[+\-]?(?:[\s-](?:rank|ranked|grade|class|tier))?$/i;
const RARITY_RE = /^(common|basic|normal|inferior|poor|trash|crude|lesser|uncommon|superior|fine|rare|elite|exceptional|epic|heroic|unique|arcane|legendary|ancient|artifact|mythic|mythical|divine|godly|transcendent|celestial|immortal|primordial)(?:[\s-](?:rarity|grade|quality|tier|rank|class|item|skill))?$/i;

/** Like `tierOf`, for words that may be anything: "(F)" can be a gender, "(Rare)" and "(A-rank)" can't. */
export function rarityOf(s: string): Tier | null {
  return s.trim().length > 3 || /^S{2,3}$/.test(s.trim()) ? tierOf(s) : null;
}

/** The tier a word such as "Epic", "A-rank" or "Rarity: Rare" stands for. */
export function tierOf(s: string): Tier | null {
  const m = s.trim().match(RARITY_RE) ?? s.trim().match(GRADE_RE);
  return m ? TIER_OF.get(m[1].toLowerCase()) ?? null : null;
}

// ── Notices ─────────────────────────────────────────────────────────────────

/** Words a system message is made of. */
export const GAME_NOUN = /\b(?:levels?|lvl|lv|skills?|xp|exp|experience|titles?|achievements?|quests?|missions?|class(?:es)?|stats?|(?:stat|skill|free|attribute|ability) points?|abilit(?:y|ies)|spells?|traits?|perks?|mana|hp|mp|dungeons?|monsters?|boss|system|tutorial|loot|players?|buffs?|debuffs?|inventory|cooldown|rewards?|party|floor|rank|evolution|bloodline|profession|gold|tier)\b/i;

export const LEVEL_UP = /\blevel(?:l?ed)?[\s-]*up\b|\b(?:has |have )?(?:reached|advanced to|risen to|increased to|gained|attained)\s+(?:the\s+)?(?:a\s+|\d+\s+)?(?:new\s+)?(?:level|lvl|lv|rank)s?\b|\brank(?:ed)?[\s-]*up\b|\bhas evolved\b|\bbreakthrough\b|\blevel (?:has )?(?:increased|risen)\b|\b(?:level|lvl|lv)\.?\s*\d+\s*(?:→|->|=>|➔|➜)\s*(?:(?:level|lvl|lv)\.?\s*)?\d+/i;

export const DANGER = /\b(?:warning|danger|penalty|penalties|failed|failure|died|dead|death|killed by|fatal|critical condition|expired|poisoned|bleeding|cursed|curse|insufficient|unable|cannot|denied|error|lost|hostile|threat)\b/i;

export const GAIN = /\b(?:completed?|obtained|acquired|received|rewards?|earned|learned|learnt|unlocked|gained|awarded|achievement|congratulations|success(?:ful|fully)?|defeated|slain|cleared|granted|restored|increased)\b/i;

/** Unbracketed lines that only a game system says. */
export const SYSTEM_OPENING = /^\W*(?:ding\b|level up\b|congratulations\b|system(?: message| notification| notice)?\s*:|(?:new |hidden |daily |main |side )?(?:quest|mission) (?:complete|completed|accepted|updated|failed|received|started|unlocked|available)\b|(?:new )?(?:skill|spell|title|ability|class|trait|perk|achievement|profession) (?:learned|learnt|acquired|unlocked|earned|gained|obtained|evolved|upgraded|available)\b|achievement unlocked\b|new (?:achievement|quest|title|skill|class|ability|spell)\s*!|(?:warning|system)\s*[:!]|you(?:'ve|’ve| have) (?:reached|gained|received|obtained|acquired|learned|unlocked|earned|slain|defeated|been awarded|been granted|leveled|levelled|entered|completed|failed|died)\b|your (?:level|skill|class|rank|race|profession|strength|agility|stamina|mana|max)\b.*\b(?:has|have) (?:increased|reached|evolved|risen|leveled|levelled)\b|[+\-−]\s?\d[\d,.]*\s?(?:xp|exp|experience|hp|mp|gold|stat points?|skill points?)\b|(?:class|profession|race|skill)\s*:\s*\[.+\] has (?:reached|evolved|leveled))/i;
