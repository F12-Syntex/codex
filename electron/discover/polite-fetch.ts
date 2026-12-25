/**
 * Web requests that go easy on the sites (electron/discover.test.ts): pages of one site start a
 * moment apart, a busy site is given longer each time, and `Retry-After` is obeyed.
 *
 * Requests carry Codex's own name. Both sites sit behind a bot check that lets a plain, honest
 * client in and turns away one that pretends to be a browser. If the check is ever shown, that is an
 * answer: we stop and say so.
 */

import { SiteError } from "./types";

export type FetchFn = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<Response>;

export interface PoliteOptions {
  fetch: FetchFn;
  userAgent: string;
  /** Least time between the starts of two page requests to one site. */
  gapMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}

/** Waits between tries while someone is looking at the screen, and during a long download. */
export const QUICK_TRIES: readonly number[] = [1500];
export const PATIENT_TRIES: readonly number[] = [2000, 8000, 30_000, 60_000];
/** A longer `Retry-After` than this ends the attempt instead of holding the queue. */
const LONGEST_WAIT = 120_000;

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new Error("aborted"));
    const stop = () => { clearTimeout(timer); reject(new Error("aborted")); };
    const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
}

function retryAfter(value: string | null, now: number): number {
  if (!value) return 0;
  const seconds = Number(value);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
  return ms > 0 ? ms : 0;
}

export class PoliteFetcher {
  private readonly nextStart = new Map<string, number>();
  private readonly gapMs: number;
  private readonly timeoutMs: number;
  private readonly sleep: NonNullable<PoliteOptions["sleep"]>;
  private readonly now: () => number;

  constructor(private readonly o: PoliteOptions) {
    this.gapMs = o.gapMs ?? 400;
    this.timeoutMs = o.timeoutMs ?? 30_000;
    this.sleep = o.sleep ?? abortableSleep;
    this.now = o.now ?? Date.now;
  }

  /** A page's HTML. `site` is its name, for messages. */
  page(url: string, site: string, waits: readonly number[] = QUICK_TRIES, signal?: AbortSignal): Promise<string> {
    return this.tries(url, site, waits, signal, true, (r) => r.text());
  }

  /** An image or other file. Not spaced out: sites serve these from a cache. */
  file(url: string, site: string, waits: readonly number[] = QUICK_TRIES, signal?: AbortSignal): Promise<Buffer> {
    return this.tries(url, site, waits, signal, false, async (r) => Buffer.from(await r.arrayBuffer()));
  }

  private async tries<T>(url: string, site: string, waits: readonly number[], signal: AbortSignal | undefined, spaced: boolean, read: (r: Response) => Promise<T>): Promise<T> {
    const host = new URL(url).host;
    for (let attempt = 0; ; attempt++) {
      if (spaced) await this.turn(host, signal);
      let asked = 0;
      try {
        const timeout = AbortSignal.timeout(this.timeoutMs);
        const r = await this.o.fetch(url, {
          headers: { "User-Agent": this.o.userAgent },
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (r.ok) return await read(r);
        if (r.headers.get("cf-mitigated") || r.status === 401 || r.status === 403) {
          throw new SiteError("blocked", `${site} is checking for bots and turned Codex away. Try again later.`);
        }
        const busy = r.status === 408 || r.status === 429 || r.status >= 500;
        if (!busy) throw new SiteError("gone", `${site} doesn't have this page any more.`);
        asked = retryAfter(r.headers.get("retry-after"), this.now());
      } catch (err) {
        if (signal?.aborted || err instanceof SiteError) throw err;
        // No connection, or it timed out: try again like a busy site.
      }
      if (attempt >= waits.length || asked > LONGEST_WAIT) {
        throw new SiteError("busy", `${site} isn't answering. Check your connection, or try again in a few minutes.`);
      }
      const wait = Math.max(waits[attempt], asked);
      // Everyone else asking this site waits too.
      if (asked) this.nextStart.set(host, this.now() + asked);
      await this.sleep(wait, signal);
    }
  }

  private async turn(host: string, signal?: AbortSignal): Promise<void> {
    const now = this.now();
    const start = Math.max(now, this.nextStart.get(host) ?? 0);
    this.nextStart.set(host, start + this.gapMs);
    if (start > now) await this.sleep(start - now, signal);
  }
}
