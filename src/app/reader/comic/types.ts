/** Where a view should move to. A new object is a new request, even to the same page. */
export interface ComicJump {
  page: number;
  /** Paged: which end of the page to show first. */
  edge: "start" | "end";
  /** Strip: how far down the page the reading line was (0–1). */
  offset?: number;
}

/** Keyboard movement, answered by whichever view is showing. */
export interface ComicViewHandle {
  /** Space / Page Down: most of a window, then the next page. */
  advance: (dir: 1 | -1) => void;
  /** Arrow down / up: a small step. */
  nudge: (dir: 1 | -1) => void;
}
