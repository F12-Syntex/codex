/**
 * Where the voice is, outside React. It changes many times a second, so what shows it (the lit word,
 * the playhead on the timeline, the player's scrubber) listens here and nothing else renders.
 */

export class Playhead {
  /** Paragraph being read (`TTSItem.index`), -1 when silent. */
  index = -1;
  /** How much of its text was read, 0 to 1. */
  frac = 0;
  /** Word on the page being read (`domWord`), -1 for none. */
  word = -1;
  private readonly words = new Set<() => void>();
  private readonly frames = new Set<() => void>();

  move(index: number, frac: number, word: number): void {
    const newWord = word !== this.word || index !== this.index;
    const moved = frac !== this.frac || index !== this.index;
    this.index = index;
    this.frac = frac;
    this.word = word;
    if (moved) this.frames.forEach((l) => l());
    if (newWord) this.words.forEach((l) => l());
  }

  /** Called when another word is read. */
  onWord = (l: () => void): (() => void) => {
    this.words.add(l);
    return () => void this.words.delete(l);
  };

  /** Called on every frame the voice moves on. */
  onFrame = (l: () => void): (() => void) => {
    this.frames.add(l);
    return () => void this.frames.delete(l);
  };
}
