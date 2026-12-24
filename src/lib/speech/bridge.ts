/** Typed renderer wrappers for `book:cast:*`, `ai:voices:*` and the `chapter.speakers` task. */

import type { JobResult } from "@shared/ai/types";
import { Priority } from "@shared/ai/types";
import type { CastMember, SpeakersInput, SpeakersOutput } from "@shared/speech/types";
import { rpc } from "@/lib/ai/rpc";

export const speech = {
  cast: (filePath: string) => rpc("book:cast:list", filePath),
  saveCast: (filePath: string, members: CastMember[]) => rpc("book:cast:save", filePath, members),
  /** Who says each line of a chunk. Cached in main, so asking again for the same text is free. */
  speakers: async (filePath: string, chapterIndex: number, input: SpeakersInput, group: string): Promise<JobResult<SpeakersOutput>> => {
    const ticket = await rpc("ai:submit", { task: "chapter.speakers", input, priority: Priority.Visible, scope: { filePath, chapterIndex }, group });
    return (await rpc("ai:result", ticket.jobId)) as JobResult<SpeakersOutput>;
  },
  premiumVoices: (refresh = false) => rpc("ai:voices:list", refresh),
  savedAudio: () => rpc("ai:voices:saved"),
  setSavedAudioLimit: (mb: number | null) => rpc("ai:voices:saved:limit", mb),
  clearSavedAudio: () => rpc("ai:voices:saved:clear"),
  cancelGroup: (group: string) => rpc("ai:cancel", { group }),
} as const;
