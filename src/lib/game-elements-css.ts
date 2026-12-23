/**
 * Styles of game elements (`electron/shared/pipeline/game.ts`): status screens, level-ups, skills,
 * quests, items and system messages. Injected with the AI formatting styles when a page has any.
 *
 * Everything is mixed from the page's own ink (`currentColor`) plus one hue per kind or rarity, so
 * the cards sit on all five papers. Sizes are in em: they follow the reader's text size.
 */

const icon = (body: string) =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='#000' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'>${body}</svg>`)}")`;

// Lucide outlines, like the rest of the app.
const ICONS = {
  status: icon("<circle cx='12' cy='8' r='5'/><path d='M20 21a8 8 0 0 0-16 0'/>"),
  levelup: icon("<path d='m17 11-5-5-5 5'/><path d='m17 18-5-5-5 5'/>"),
  skill: icon("<path d='M12 3 10.1 8.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z'/>"),
  quest: icon("<path d='M4 22V4a1 1 0 0 1 .4-.8A6 6 0 0 1 8 2c3 0 5 2 7.3 2q2 0 3.7-1a.6.6 0 0 1 1 .5v10a1 1 0 0 1-.4.8A6 6 0 0 1 16 15.500c-3 0-5-2-8-2a6 6 0 0 0-4 1.500'/>"),
  item: icon("<path d='M6 3h12l4 6-10 13L2 9Z'/><path d='M11 3 8 9l4 13 4-13-3-6'/><path d='M2 9h20'/>"),
  notice: icon("<path d='M10.3 21a1.9 1.900 0 0 0 3.400 0'/><path d='M3.300 15.300A1 1 0 0 0 4 17h16a1 1 0 0 0 .7-1.700C19.400 14 18 12.500 18 8A6 6 0 0 0 6 8c0 4.500-1.400 6-2.700 7.300'/>"),
  danger: icon("<path d='m21.700 18-8-14a2 2 0 0 0-3.500 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.700-3'/><path d='M12 9v4'/><path d='M12 17h.01'/>"),
  gain: icon("<circle cx='12' cy='12' r='10'/><path d='m8 12 3 3 5-6'/>"),
};

const fills = Array.from({ length: 21 }, (_, i) => `.ai-fmt-game-fill-${i * 5}::after { width: ${i * 5}%; }`).join("\n");

export const GAME_ELEMENT_STYLES = `
[data-reading-theme] { --game-l: 0.80; --game-c: 1; --game-bar: 0.68; }
[data-reading-theme="light"] { --game-l: 0.48; --game-c: 1.15; --game-bar: 0.60; }
[data-reading-theme="sepia"] { --game-l: 0.44; --game-c: 0.95; --game-bar: 0.56; }

.ai-fmt-game {
  --game-hue: oklch(var(--game-l) calc(0.10 * var(--game-c)) 250);
  --game-icon: ${ICONS.status};
  --game-dim: color-mix(in oklab, currentColor 72%, transparent);
  --game-line: color-mix(in oklab, currentColor 10%, transparent);
  position: relative;
  display: block;
  clear: both; /* below a drop cap, never beside it */
  box-sizing: border-box;
  margin: 0.35em 0;
  padding: 0.7em 0.95em;
  border-radius: 12px;
  background: color-mix(in oklab, var(--game-hue) 6%, color-mix(in oklab, currentColor 3%, transparent));
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--game-hue) 26%, transparent);
  font-family: var(--font-ui, system-ui, sans-serif);
  font-size: 0.84em;
  line-height: 1.5;
  text-indent: 0;
  text-align: left;
  hyphens: manual;
  letter-spacing: normal;
  word-spacing: normal;
  overflow-wrap: anywhere;
  break-inside: avoid;
}
/* A screen longer than a column runs on to the next one, never cutting a row in half. */
.ai-fmt-game-tall { break-inside: auto; box-decoration-break: clone; -webkit-box-decoration-break: clone; }
.ai-fmt-game-row, .ai-fmt-game-line, .ai-fmt-game-li, .ai-fmt-game-entity, .ai-fmt-game-head { break-inside: avoid; }
.ai-fmt-game-head, .ai-fmt-game-section { break-after: avoid; }

.ai-fmt-game-status  { --game-hue: oklch(var(--game-l) calc(0.10 * var(--game-c)) 250); --game-icon: ${ICONS.status}; }
.ai-fmt-game-levelup { --game-hue: oklch(var(--game-l) calc(0.13 * var(--game-c)) 85); --game-icon: ${ICONS.levelup}; }
.ai-fmt-game-skill   { --game-hue: oklch(var(--game-l) calc(0.11 * var(--game-c)) 295); --game-icon: ${ICONS.skill}; }
.ai-fmt-game-quest   { --game-hue: oklch(var(--game-l) calc(0.12 * var(--game-c)) 65); --game-icon: ${ICONS.quest}; }
.ai-fmt-game-item    { --game-hue: oklch(var(--game-l) calc(0.08 * var(--game-c)) 200); --game-icon: ${ICONS.item}; }
.ai-fmt-game-notice  { --game-hue: oklch(var(--game-l) calc(0.07 * var(--game-c)) 230); --game-icon: ${ICONS.notice}; }
.ai-fmt-game-gain    { --game-hue: oklch(var(--game-l) calc(0.12 * var(--game-c)) 155); --game-icon: ${ICONS.gain}; }
.ai-fmt-game-danger  { --game-hue: oklch(var(--game-l) calc(0.15 * var(--game-c)) 25); --game-icon: ${ICONS.danger}; }
.ai-fmt-game-quest.ai-fmt-game-gain, .ai-fmt-game-quest.ai-fmt-game-danger { --game-icon: ${ICONS.quest}; }

/* Rarity: on a card it colours the frame, on a word the word. */
.ai-fmt-game-is-common    { --game-hue: oklch(var(--game-l) 0.015 250); }
.ai-fmt-game-is-uncommon  { --game-hue: oklch(var(--game-l) calc(0.13 * var(--game-c)) 150); }
.ai-fmt-game-is-rare      { --game-hue: oklch(var(--game-l) calc(0.13 * var(--game-c)) 245); }
.ai-fmt-game-is-epic      { --game-hue: oklch(var(--game-l) calc(0.15 * var(--game-c)) 305); }
.ai-fmt-game-is-legendary { --game-hue: oklch(var(--game-l) calc(0.14 * var(--game-c)) 70); }
.ai-fmt-game-is-mythic    { --game-hue: oklch(var(--game-l) calc(0.17 * var(--game-c)) 15); }
.ai-fmt-game-is-epic.ai-fmt-game, .ai-fmt-game-is-legendary.ai-fmt-game, .ai-fmt-game-is-mythic.ai-fmt-game {
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--game-hue) 48%, transparent), inset 0 0 26px -12px var(--game-hue);
}

/* Brackets, colons and drawn lines the card stands in for: in the text, not on the page. */
.ai-fmt-game-mark { font-size: 0; }
/* Out of the flow where the words beside it are blocks, or it would leave an empty line. */
.ai-fmt-game-row > .ai-fmt-game-mark, .ai-fmt-game-head > .ai-fmt-game-mark { position: absolute; }
.ai-fmt-game-rule { height: 0; overflow: hidden; line-height: 0; }

.ai-fmt-game-head, .ai-fmt-game-hero { position: relative; padding-left: 1.75em; }
.ai-fmt-game-head::before, .ai-fmt-game-hero::before,
.ai-fmt-game-notice > .ai-fmt-game-line::before, .ai-fmt-game-levelup > .ai-fmt-game-line::before,
.ai-fmt-game-entity::before {
  content: "";
  position: absolute;
  left: 0;
  top: 0.18em;
  width: 1.15em;
  height: 1.15em;
  background: var(--game-hue);
  -webkit-mask: var(--game-icon) center / contain no-repeat;
  mask: var(--game-icon) center / contain no-repeat;
}
.ai-fmt-game-head { margin-bottom: 0.3em; }
.ai-fmt-game-head:only-child, .ai-fmt-game-head:last-child { margin-bottom: 0; }
.ai-fmt-game-head + .ai-fmt-game-head { padding-left: 0; }
.ai-fmt-game-head + .ai-fmt-game-head::before { content: none; }
.ai-fmt-game-over { display: block; font-size: 0.86em; color: var(--game-hue); font-weight: 600; }
.ai-fmt-game-over ~ .ai-fmt-game-title { display: block; }
.ai-fmt-game-title { font-weight: 650; font-size: 1.06em; }
.ai-fmt-game-skill .ai-fmt-game-title, .ai-fmt-game-item .ai-fmt-game-title { color: color-mix(in oklab, var(--game-hue) 62%, currentColor); }

.ai-fmt-game-section {
  margin-top: 0.75em;
  padding-bottom: 0.15em;
  font-size: 0.9em;
  font-weight: 650;
  color: var(--game-hue);
}
.ai-fmt-game-section:first-child { margin-top: 0; }

/* Label left, value right, joined by a hairline under each pair. */
.ai-fmt-game-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  column-gap: 1em;
  padding: 0.22em 0;
}
.ai-fmt-game-row + .ai-fmt-game-row, .ai-fmt-game-grid + .ai-fmt-game-row, .ai-fmt-game-row + .ai-fmt-game-grid { border-top: 1px solid var(--game-line); }
.ai-fmt-game-label { color: var(--game-dim); }
.ai-fmt-game-value { font-weight: 600; font-variant-numeric: tabular-nums; text-align: right; margin-left: auto; }
.ai-fmt-game-row-long { display: block; }
.ai-fmt-game-row-long .ai-fmt-game-label { display: block; font-size: 0.92em; }
.ai-fmt-game-row-long .ai-fmt-game-value { display: block; margin-left: 0; text-align: left; font-weight: 450; }
.ai-fmt-game-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(10.5em, 1fr)); column-gap: 1.8em; }
.ai-fmt-game-grid > .ai-fmt-game-row { border-top: 0; box-shadow: 0 1px 0 var(--game-line); }

.ai-fmt-game-bar {
  flex: 0 0 100%;
  display: block;
  height: 5px;
  margin: 0.3em 0 0.25em;
  border-radius: 99px;
  overflow: hidden;
  background: color-mix(in oklab, currentColor 12%, transparent);
}
.ai-fmt-game-bar::after { content: ""; display: block; height: 100%; border-radius: 99px; background: var(--game-hue); }
.ai-fmt-game-bar-hp::after { background: oklch(var(--game-bar) 0.17 25); }
.ai-fmt-game-bar-mp::after { background: oklch(var(--game-bar) 0.14 250); }
.ai-fmt-game-bar-sp::after { background: oklch(var(--game-bar) 0.13 150); }
.ai-fmt-game-bar-xp::after { background: oklch(calc(var(--game-bar) + 0.06) 0.13 80); }
${fills}

.ai-fmt-game-text { display: block; margin: 0.25em 0; color: color-mix(in oklab, currentColor 84%, transparent); }
.ai-fmt-game-li { position: relative; padding: 0.12em 0 0.12em 1.1em; }
.ai-fmt-game-li::before { content: ""; position: absolute; left: 0.2em; top: 0.72em; width: 0.32em; height: 0.32em; border-radius: 99px; background: var(--game-hue); }

.ai-fmt-game-entity { position: relative; padding-left: 1.75em; }
.ai-fmt-game-entity + .ai-fmt-game-entity { margin-top: 0.55em; padding-top: 0.55em; border-top: 1px solid var(--game-line); }
.ai-fmt-game-entity + .ai-fmt-game-entity::before { top: 0.75em; }
.ai-fmt-game-status > .ai-fmt-game-entity, .ai-fmt-game-quest > .ai-fmt-game-entity { padding-left: 0; }
.ai-fmt-game-status > .ai-fmt-game-entity::before, .ai-fmt-game-quest > .ai-fmt-game-entity::before { content: none; }

/* System messages: one quiet strip each. */
.ai-fmt-game-notice > .ai-fmt-game-line, .ai-fmt-game-levelup > .ai-fmt-game-line { position: relative; padding-left: 1.75em; font-weight: 500; }
.ai-fmt-game-line + .ai-fmt-game-line { margin-top: 0.4em; }

/* Level-up: the one moment that may glow. Glows are inset: an outer one shows on the page beside it. */
.ai-fmt-game-levelup {
  background:
    radial-gradient(120% 140% at 0% 0%, color-mix(in oklab, var(--game-hue) 20%, transparent), transparent 62%),
    color-mix(in oklab, var(--game-hue) 6%, transparent);
  box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--game-hue) 42%, transparent), inset 0 0 30px -12px var(--game-hue);
}
.ai-fmt-game-hero { font-size: 1.14em; font-weight: 650; padding-left: 1.54em; }
.ai-fmt-game-hero + .ai-fmt-game-line { margin-top: 0.45em; }

/* Words inside a card or the prose. */
.ai-fmt-game-num { font-weight: 700; color: var(--game-hue); font-variant-numeric: tabular-nums; }
.ai-fmt-game-up { font-weight: 650; color: oklch(var(--game-l) calc(0.13 * var(--game-c)) 150); }
.ai-fmt-game-down { font-weight: 650; color: oklch(var(--game-l) calc(0.15 * var(--game-c)) 25); }
.ai-fmt-game-was { opacity: 0.72; font-weight: 450; }
.ai-fmt-game-now { color: oklch(var(--game-l) calc(0.13 * var(--game-c)) 150); font-weight: 700; }
.ai-fmt-game-tier { font-weight: 650; color: var(--game-hue); }
.ai-fmt-game-term { font-weight: 600; color: color-mix(in oklab, var(--game-hue, oklch(var(--game-l) calc(0.09 * var(--game-c)) 250)) 78%, currentColor); }

.ai-fmt-game-table table { width: 100%; border-collapse: collapse; }
.ai-fmt-game-table td, .ai-fmt-game-table th { padding: 0.25em 0.6em 0.25em 0; border-bottom: 1px solid var(--game-line); text-align: left; vertical-align: top; font-variant-numeric: tabular-nums; }
.ai-fmt-game-table th { color: var(--game-hue); font-weight: 650; }
.ai-fmt-game-table tr:last-child td { border-bottom: 0; }
`;
