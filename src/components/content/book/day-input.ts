/** Finish dates in `<input type="date">`. */

const pad = (n: number) => String(n).padStart(2, "0");

/** ms → the local calendar day, as the input wants it. */
export function toDay(ms: number | undefined): string {
  if (ms === undefined) return "";
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Local noon, so the day survives time-zone changes. */
export function fromDay(day: string): number | null {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(day);
  // Half-typed years ("0002") reach the input too.
  if (!m || Number(m[1]) < 1900) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime();
}
