/**
 * Game cards as Studio planes: one flat fill, no outline, no glow. Laid over the card layout in
 * `@/lib/game-elements-css`; the fill comes from the paper, so all five papers work.
 */
export const GAME_CARD_PLANES = `
.ai-fmt-game, .ai-fmt-game-levelup, .ai-fmt-game-is-epic.ai-fmt-game, .ai-fmt-game-is-legendary.ai-fmt-game, .ai-fmt-game-is-mythic.ai-fmt-game {
  margin: 0.7em 0;
  padding: 0.95em 1.2em;
  border-radius: var(--radius-xl);
  background: var(--fill-tertiary);
  box-shadow: none;
}
.ai-fmt-game-levelup, .ai-fmt-game-danger { background: color-mix(in oklab, var(--game-hue) 14%, transparent); }
.ai-fmt-game-title { font-size: 1.2em; }
`;
