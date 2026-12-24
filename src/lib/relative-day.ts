/** "today", "yesterday", "Monday", "12 March", "12 March 2024": when something was saved, mid-sentence. */
export function relativeDay(ms: number, now = Date.now()): string {
  if (!ms) return "";
  const at = new Date(ms);
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(new Date(now)) - midnight(at)) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return at.toLocaleDateString("en-GB", { weekday: "long" });
  const year = at.getFullYear() === new Date(now).getFullYear() ? undefined : "numeric";
  return at.toLocaleDateString("en-GB", { day: "numeric", month: "long", year });
}
