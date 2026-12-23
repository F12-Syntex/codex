/** URL checks for the window and protocol handlers (electron/url-guard.test.ts). */

import path from "path";

/** Web links only: `file:`, `javascript:` and custom schemes never leave the app. */
export function isWebUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

/** True when `to` stays on the page's own origin (`app://.` in builds, localhost in dev). */
export function isSameApp(to: string, appOrigin: string): boolean {
  try {
    const a = new URL(to);
    const b = new URL(appOrigin);
    return a.protocol === b.protocol && a.host === b.host;
  } catch {
    return false;
  }
}

/** File under `root` for a request path, or null when it would escape (`..%2f`) or is malformed. */
export function resolveInside(root: string, urlPath: string): string | null {
  let rel: string;
  try {
    rel = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  const base = path.resolve(root);
  const full = path.resolve(base, `.${path.sep}${rel}`);
  return full.startsWith(base + path.sep) ? full : null;
}
