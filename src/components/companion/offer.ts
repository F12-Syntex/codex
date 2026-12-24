"use client";

/** What the reader is being offered right now (a check-in, a series catch-up, the way back to a dialog
 *  set aside). Published by `ReaderCompanions`, shown in the tool bar so it never covers the text. */

import * as React from "react";

export interface Offer {
  label: string;
  closeLabel: string;
  onOpen: () => void;
  onClose: () => void;
}

let current: Offer | null = null;
const listeners = new Set<() => void>();
const set = (o: Offer | null) => {
  current = o;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};

export const useOffer = (): Offer | null => React.useSyncExternalStore(subscribe, () => current, () => null);

/** Publishes `offer` while the caller is mounted; null takes it back. */
export function usePublishOffer(offer: Offer | null) {
  const latest = React.useRef(offer);
  React.useEffect(() => { latest.current = offer; });
  const { label, closeLabel } = offer ?? {};
  React.useEffect(() => {
    if (label === undefined || closeLabel === undefined) return;
    const mine: Offer = { label, closeLabel, onOpen: () => latest.current?.onOpen(), onClose: () => latest.current?.onClose() };
    set(mine);
    return () => { if (current === mine) set(null); };
  }, [label, closeLabel]);
}
