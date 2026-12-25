import { rpc } from "@/lib/ai/rpc";

/** Typed wrappers over the `book:heat:*` channels. */
export const heatApi = {
  get: (filePath: string) => rpc("book:heat:get", filePath),
  set: (filePath: string, chapterIndex: number, score: number | null) => rpc("book:heat:set", filePath, chapterIndex, score),
  score: (filePath: string, chapterIndex: number) => rpc("book:heat:score", filePath, chapterIndex),
  plan: (filePath: string) => rpc("book:heat:plan", filePath),
  catchUp: (filePath: string, count: number) => rpc("book:heat:catchUp", filePath, count),
  stop: (filePath: string) => rpc("book:heat:stop", filePath),
};
