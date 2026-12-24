/** Codex's history, read from its public repository: commits, and the releases they belong to. */

const REPO = "https://api.github.com/repos/F12-Syntex/codex";

interface GitHubRelease { tag_name: string; name: string; body: string; html_url: string }
interface GitHubCommit { sha: string; commit: { message: string; committer: { date: string } | null } }
interface GitHubTag { name: string; commit: { sha: string } }

export type ChangeKind = "feature" | "improvement" | "fix" | "chore";

export interface Change {
  id: string;
  kind: ChangeKind;
  title: string;
  /** The rest of the commit message. */
  details: string;
}

export interface Version {
  id: string;
  /** Null for work after the newest numbered version. */
  number: string | null;
  date: string;
  changes: Change[];
  release?: { name: string | null; notes: string; url: string };
}

/** What each kind of commit is called, by its conventional-commit prefix. */
const PREFIXES: Record<string, ChangeKind> = {
  feat: "feature", feature: "feature", fix: "fix", hotfix: "fix", perf: "improvement", refactor: "improvement", style: "improvement",
};

/** Sorts a commit title into a kind, and drops the prefix readers have no use for. */
export function classify(title: string): { kind: ChangeKind; title: string } {
  const prefix = title.match(/^(\w+)(\([^)]*\))?!?:\s*/);
  let text = title;
  let kind: ChangeKind = "improvement";
  if (prefix) {
    text = title.slice(prefix[0].length);
    kind = PREFIXES[prefix[1].toLowerCase()] ?? "chore";
  } else if (/^⚡/u.test(title)) text = title.replace(/^⚡\s*(Bolt:\s*)?(\[[^\]]*\]\s*)?/u, "");
  else if (/^(merge|update|bump)\b/i.test(title)) kind = "chore";
  else if (/^(add|new|introduce|implement)\b/i.test(title)) kind = "feature";
  else if (/^fix/i.test(title)) kind = "fix";
  text = text.trim() || title;
  return { kind, title: text.charAt(0).toUpperCase() + text.slice(1) };
}

const NUMBER = /\(v?(\d+\.\d+\.\d+)\)\s*$/;

export function isOlder(a: string, b: string): boolean {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
}

async function all<T>(path: string): Promise<T[]> {
  const found: T[] = [];
  for (let page = 1; page <= 5; page++) {
    const res = await fetch(`${REPO}/${path}?per_page=100&page=${page}`);
    if (!res.ok) throw new Error(`${path}: ${res.status}`);
    const part = (await res.json()) as T[];
    found.push(...part);
    if (part.length < 100) break;
  }
  return found;
}

/** Notes GitHub or a script made from commit titles; the sorted list of changes says the same, readably. */
const isCommitList = (notes: string) =>
  notes.split("\n").filter((l) => l.trim()).every((l) => /^\s*[-*]\s+\w+(\([^)]*\))?!?:/.test(l) || /^#|full changelog/i.test(l.trim()));

/** Newest first. A numbered commit opens a version; unnumbered ones below it shipped with it. */
export function group(commits: GitHubCommit[], releases: GitHubRelease[], tags: GitHubTag[]): Version[] {
  const releaseByTag = new Map(releases.map((r) => [r.tag_name, r]));
  const tagBySha = new Map(tags.map((t) => [t.commit.sha, t.name]));
  const versions: Version[] = [];
  for (const { sha, commit } of commits) {
    const [first, ...rest] = commit.message.split("\n");
    const tag = tagBySha.get(sha);
    const number = first.match(NUMBER)?.[1] ?? tag?.match(/^v?(\d+\.\d+\.\d+)/)?.[1] ?? null;
    let v = versions.at(-1);
    if (!v || (number !== null && number !== v.number)) {
      v = { id: sha, number, date: commit.committer?.date ?? "", changes: [] };
      versions.push(v);
    }
    v.changes.push({ id: sha, details: rest.join("\n").trim(), ...classify(first.replace(NUMBER, "").trim() || first) });
    const release = tag ? releaseByTag.get(tag) : undefined;
    if (release && !v.release) v.release = { name: release.name && release.name !== release.tag_name ? release.name : null, notes: isCommitList(release.body ?? "") ? "" : release.body, url: release.html_url };
  }
  return versions;
}

export async function loadHistory(): Promise<{ versions: Version[]; newest: string | null }> {
  const [commits, releases, tags] = await Promise.all([all<GitHubCommit>("commits"), all<GitHubRelease>("releases"), all<GitHubTag>("tags")]);
  return { versions: group(commits, releases, tags), newest: releases[0]?.tag_name.replace(/^v/, "") ?? null };
}
