"use client";

import * as React from "react";

const KEY = "codex:recent-searches";
const MAX = 8;

function read(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(list) ? list.filter((q): q is string => typeof q === "string") : [];
  } catch {
    return [];
  }
}

/** Searches that led somewhere, newest first. */
export function useRecentSearches() {
  const [recent, setRecent] = React.useState(read);
  const put = (list: string[]) => {
    setRecent(list);
    localStorage.setItem(KEY, JSON.stringify(list));
  };
  return {
    recent,
    remember: (query: string) => {
      const q = query.trim();
      if (q) put([q, ...read().filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, MAX));
    },
    forget: (query: string) => put(read().filter((x) => x !== query)),
  };
}
