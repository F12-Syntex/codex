import { contextBridge, ipcRenderer } from "electron";

// ── RPC / event allowlists ──────────────────────────────────────────────────
// Sandboxed preloads cannot `require` local modules, so these are copies of `isAllowedChannel` /
// `isAllowedEvent` from `electron/shared/rpc.ts`. `electron/foundation.test.ts` fails if they drift.
const RPC_CHANNEL_RE = /^(ai|chapters|bulk|style|book|lexicon|knowledge|assistant|vocab|library):/;
const EVENT_CHANNELS: readonly string[] = ["ai:event"];

function isAllowedChannel(channel: unknown): channel is string {
  return typeof channel === "string" && channel.length <= 128 && RPC_CHANNEL_RE.test(channel);
}

function isAllowedEvent(event: unknown): event is string {
  return typeof event === "string" && EVENT_CHANNELS.includes(event);
}

/** Subscribe to `channel`; returns an unsubscriber that removes exactly this listener. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- payload types are per channel (see electron.d.ts)
function subscribe(channel: string, listener: (event: Electron.IpcRendererEvent, ...args: any[]) => void): () => void {
  ipcRenderer.on(channel, listener);
  return () => { ipcRenderer.removeListener(channel, listener); };
}

contextBridge.exposeInMainWorld("electronAPI", {
  // Typed RPC for the new areas (see electron/shared/rpc.ts). Rejects non-allowlisted channels.
  rpc: (channel: string, ...args: unknown[]) => {
    if (!isAllowedChannel(channel)) {
      return Promise.reject(new Error(`rpc: channel "${String(channel)}" is not allowed`));
    }
    return ipcRenderer.invoke(channel, ...args);
  },
  // Main → renderer events (currently only "ai:event"). Returns an unsubscriber.
  on: (event: string, callback: (payload: unknown) => void) => {
    if (!isAllowedEvent(event)) throw new Error(`on: event "${String(event)}" is not allowed`);
    return subscribe(event, (_event, payload) => callback(payload));
  },

  platform: process.platform,
  isDev: process.env.NODE_ENV === "development",
  minimize: () => ipcRenderer.send("window:minimize"),
  maximize: () => ipcRenderer.send("window:maximize"),
  close: () => ipcRenderer.send("window:close"),
  onMaximized: (callback: (maximized: boolean) => void) =>
    subscribe("window:maximized", (_event, maximized) => callback(maximized)),

  // Library operations
  importFiles: (section: string, view: string) =>
    ipcRenderer.invoke("library:import-files", section, view),
  selectFolder: () => ipcRenderer.invoke("library:select-folder"),
  scanFolder: (folderPath: string, section: string, view: string) =>
    ipcRenderer.invoke("library:scan-folder", folderPath, section, view),
  getItems: (section: string) =>
    ipcRenderer.invoke("library:get-items", section),
  deleteItem: (id: number) =>
    ipcRenderer.invoke("library:delete-item", id),
  moveItem: (id: number, view: string) =>
    ipcRenderer.invoke("library:move-item", id, view),
  transferItem: (id: number, section: string, view: string) =>
    ipcRenderer.invoke("library:transfer-item", id, section, view),
  updateItemMeta: (id: number, fields: { title?: string; author?: string; cover?: string }) =>
    ipcRenderer.invoke("library:update-item-meta", id, fields),

  // Settings
  getSetting: (key: string) =>
    ipcRenderer.invoke("library:get-setting", key),
  setSetting: (key: string, value: string) =>
    ipcRenderer.invoke("library:set-setting", key, value),
  getAllSettings: () =>
    ipcRenderer.invoke("library:get-all-settings"),

  // Reader
  openReader: (bookInfo: { id: number; title: string; author: string; filePath: string; cover: string; format: string }) =>
    ipcRenderer.invoke("reader:open", bookInfo),

  // Reader content
  getBookContent: (filePath: string, format: string) =>
    ipcRenderer.invoke("reader:get-content", filePath, format),

  // Style Dictionary
  openStyleDictionary: (info: { filePath: string; title: string }) =>
    ipcRenderer.invoke("style-dictionary:open", info),

  // Buddy
  openBuddy: (info: { filePath: string; title: string; currentChapter: number; totalChapters: number; threadId?: string }) =>
    ipcRenderer.invoke("buddy:open", info),

  // Wiki
  openWiki: (info: { filePath: string; title: string; entryId?: string }) =>
    ipcRenderer.invoke("wiki:open", info),

  // Wiki DB operations
  wikiUpsertEntry: (entry: { id: string; filePath: string; name: string; type: string; shortDescription?: string; description?: string; color?: string; firstAppearance?: number; significance?: number; status?: string }) =>
    ipcRenderer.invoke("wiki:upsert-entry", entry),
  wikiGetEntries: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-entries", filePath),
  wikiGetEntry: (filePath: string, entryId: string) =>
    ipcRenderer.invoke("wiki:get-entry", filePath, entryId),
  wikiDeleteEntry: (filePath: string, entryId: string) =>
    ipcRenderer.invoke("wiki:delete-entry", filePath, entryId),
  wikiPurgeNullEntries: (filePath: string) =>
    ipcRenderer.invoke("wiki:purge-null-entries", filePath),

  wikiAddAliases: (filePath: string, entryId: string, aliases: Array<string | { alias: string; alias_type?: string; relevance?: number }>) =>
    ipcRenderer.invoke("wiki:add-aliases", filePath, entryId, aliases),
  wikiGetAliases: (filePath: string, entryId: string) =>
    ipcRenderer.invoke("wiki:get-aliases", filePath, entryId),

  wikiAddDetails: (filePath: string, entryId: string, details: { chapterIndex: number; category: string; content: string; relevance?: number; sourceText?: string }[]) =>
    ipcRenderer.invoke("wiki:add-details", filePath, entryId, details),
  wikiGetDetails: (filePath: string, entryId: string, maxChapter?: number) =>
    ipcRenderer.invoke("wiki:get-details", filePath, entryId, maxChapter),
  wikiSupersedeDetails: (filePath: string, entryId: string, category: string, currentChapter: number) =>
    ipcRenderer.invoke("wiki:supersede-details", filePath, entryId, category, currentChapter),

  wikiAddRelationship: (filePath: string, rel: { sourceId: string; targetId: string; relation: string; sinceChapter: number; description?: string }) =>
    ipcRenderer.invoke("wiki:add-relationship", filePath, rel),
  wikiGetRelationships: (filePath: string, entryId: string, maxChapter?: number) =>
    ipcRenderer.invoke("wiki:get-relationships", filePath, entryId, maxChapter),

  wikiAddAppearance: (filePath: string, entryId: string, chapterIndex: number) =>
    ipcRenderer.invoke("wiki:add-appearance", filePath, entryId, chapterIndex),
  wikiGetAppearances: (filePath: string, entryId: string) =>
    ipcRenderer.invoke("wiki:get-appearances", filePath, entryId),
  wikiGetAllRelationships: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-all-relationships", filePath),
  wikiGetAllAppearanceCounts: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-all-appearance-counts", filePath),

  wikiUpsertChapterSummary: (filePath: string, summary: { chapterIndex: number; summary: string; keyEvents?: string; activeEntities?: string; mood?: string }) =>
    ipcRenderer.invoke("wiki:upsert-chapter-summary", filePath, summary),
  wikiGetChapterSummaries: (filePath: string, fromCh: number, toCh: number) =>
    ipcRenderer.invoke("wiki:get-chapter-summaries", filePath, fromCh, toCh),
  wikiGetAllChapterSummaries: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-all-chapter-summaries", filePath),

  wikiUpsertArc: (filePath: string, arc: { id: string; name: string; description?: string; arcType?: string; status?: string; startChapter: number; endChapter?: number | null }) =>
    ipcRenderer.invoke("wiki:upsert-arc", filePath, arc),
  wikiGetActiveArcs: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-active-arcs", filePath),
  wikiGetAllArcs: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-all-arcs", filePath),
  wikiAddArcBeat: (filePath: string, arcId: string, beat: { chapterIndex: number; beatType: string; description: string }) =>
    ipcRenderer.invoke("wiki:add-arc-beat", filePath, arcId, beat),
  wikiGetArcBeats: (filePath: string, arcId: string) =>
    ipcRenderer.invoke("wiki:get-arc-beats", filePath, arcId),
  wikiAddArcEntity: (filePath: string, arcId: string, entryId: string, role: string) =>
    ipcRenderer.invoke("wiki:add-arc-entity", filePath, arcId, entryId, role),
  wikiGetArcEntities: (filePath: string, arcId: string) =>
    ipcRenderer.invoke("wiki:get-arc-entities", filePath, arcId),
  wikiDeleteArc: (filePath: string, arcId: string) =>
    ipcRenderer.invoke("wiki:delete-arc", filePath, arcId),
  wikiMergeArcs: (filePath: string, sourceArcIds: string[], targetArcId: string) =>
    ipcRenderer.invoke("wiki:merge-arcs", filePath, sourceArcIds, targetArcId),

  wikiMarkProcessed: (filePath: string, chapterIndex: number) =>
    ipcRenderer.invoke("wiki:mark-processed", filePath, chapterIndex),
  wikiUnmarkProcessed: (filePath: string, chapterIndex: number) =>
    ipcRenderer.invoke("wiki:unmark-processed", filePath, chapterIndex),
  wikiGetProcessed: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-processed", filePath),

  wikiGetMeta: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-meta", filePath),
  wikiUpsertMeta: (filePath: string, bookTitle: string) =>
    ipcRenderer.invoke("wiki:upsert-meta", filePath, bookTitle),

  wikiGetEntityIndex: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-entity-index", filePath),
  wikiGetRecentEntities: (filePath: string, lastN: number, currentChapter: number) =>
    ipcRenderer.invoke("wiki:get-recent-entities", filePath, lastN, currentChapter),

  wikiClear: (filePath: string) =>
    ipcRenderer.invoke("wiki:clear", filePath),
  wikiClearAll: () =>
    ipcRenderer.invoke("wiki:clear-all"),
  wikiClearChapterData: (filePath: string, chapterIndex: number) =>
    ipcRenderer.invoke("wiki:clear-chapter-data", filePath, chapterIndex),
  wikiGetAllAliases: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-all-aliases", filePath),
  clearSettingsByPrefix: (prefix: string) =>
    ipcRenderer.invoke("settings:clear-prefix", prefix),
  wikiMigrateJson: (filePath: string) =>
    ipcRenderer.invoke("wiki:migrate-json", filePath),

  wikiMergeEntries: (filePath: string, sourceId: string, targetId: string) =>
    ipcRenderer.invoke("wiki:merge-entries", filePath, sourceId, targetId),
  wikiUnmergeEntries: (filePath: string, mergeLogId: number) =>
    ipcRenderer.invoke("wiki:unmerge-entries", filePath, mergeLogId),
  wikiGetMergeLog: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-merge-log", filePath),

  wikiUpsertMCStat: (filePath: string, stat: { key: string; category: string; name: string; value: string | null; isActive: boolean; chapter: number }) =>
    ipcRenderer.invoke("wiki:upsert-mc-stat", filePath, stat),
  wikiGetMCStats: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-mc-stats", filePath),
  wikiSetMCEntityId: (filePath: string, entityId: string) =>
    ipcRenderer.invoke("wiki:set-mc-entity-id", filePath, entityId),
  wikiGetMCEntityId: (filePath: string) =>
    ipcRenderer.invoke("wiki:get-mc-entity-id", filePath),

  // Simulate
  simUpsertBranch: (branch: { id: string; filePath: string; entityId: string; entityName: string; chapterIndex: number; truncateAfterPara: number }) =>
    ipcRenderer.invoke("sim:upsert-branch", branch),
  simGetBranches: (filePath: string) =>
    ipcRenderer.invoke("sim:get-branches", filePath),
  simGetSegments: (filePath: string, branchId: string) =>
    ipcRenderer.invoke("sim:get-segments", filePath, branchId),
  simAddSegment: (segment: { filePath: string; branchId: string; segmentIndex: number; userInput: string; htmlParagraphs: string }) =>
    ipcRenderer.invoke("sim:add-segment", segment),
  simDeleteBranch: (filePath: string, branchId: string) =>
    ipcRenderer.invoke("sim:delete-branch", filePath, branchId),

  // Bookmarks
  getBookmarks: (filePath: string) =>
    ipcRenderer.invoke("bookmarks:get", filePath),
  addBookmark: (filePath: string, chapterIndex: number, paragraphIndex: number, label: string) =>
    ipcRenderer.invoke("bookmarks:add", filePath, chapterIndex, paragraphIndex, label),
  deleteBookmark: (id: number) =>
    ipcRenderer.invoke("bookmarks:delete", id),

  // Quotes
  quotesGet: (filePath: string) =>
    ipcRenderer.invoke("quotes:get", filePath),
  quotesGetAll: () =>
    ipcRenderer.invoke("quotes:get-all"),
  quotesAdd: (filePath: string, chapterIndex: number, paragraphIndex: number, text: string, chapterTitle: string, bookTitle: string) =>
    ipcRenderer.invoke("quotes:add", filePath, chapterIndex, paragraphIndex, text, chapterTitle, bookTitle),
  quotesUpdate: (id: number, fields: { speaker?: string; kind?: string; note?: string; aiEnhanced?: boolean }) =>
    ipcRenderer.invoke("quotes:update", id, fields),
  quotesDelete: (id: number) =>
    ipcRenderer.invoke("quotes:delete", id),
  openQuotes: (info: { filePath?: string; title?: string }) =>
    ipcRenderer.invoke("quotes:open", info),

  // TTS
  ttsGetVoices: () => ipcRenderer.invoke("tts:get-voices"),
  ttsGetPaidVoices: (force?: boolean) => ipcRenderer.invoke("tts:get-paid-voices", force),
  ttsSynthesize: (text: string, voice: string, rate: string, pitch?: string, volume?: string) =>
    ipcRenderer.invoke("tts:synthesize", text, voice, rate, pitch, volume),
  // Shell
  openExternal: (url: string) =>
    ipcRenderer.invoke("shell:open-external", url),
  showItemInFolder: (filePath: string) =>
    ipcRenderer.invoke("shell:show-item-in-folder", filePath),

  // Library change events
  onLibraryChanged: (callback: () => void) =>
    subscribe("library:items-changed", () => callback()),

  // Reading Activity
  recordPageView: (filePath: string, title: string, chapterIndex: number, chapterTitle: string, pageIndex: number, totalPages: number, totalChapters: number) =>
    ipcRenderer.invoke("activity:record-page", filePath, title, chapterIndex, chapterTitle, pageIndex, totalPages, totalChapters),
  getReadingActivity: (filePath?: string, limit?: number) =>
    ipcRenderer.invoke("activity:get", filePath, limit),
  getReadingStats: () =>
    ipcRenderer.invoke("activity:stats"),

  // Installer (dev-only)
  installerGetSources: () =>
    ipcRenderer.invoke("installer:sources"),
  installerSearch: (sourceId: string, keyword: string, page: number) =>
    ipcRenderer.invoke("installer:search", sourceId, keyword, page),
  installerNovelInfo: (sourceId: string, url: string) =>
    ipcRenderer.invoke("installer:novel-info", sourceId, url),
  installerQueueDownload: (sourceId: string, novelInfo: unknown) =>
    ipcRenderer.invoke("installer:queue-download", sourceId, novelInfo),
  installerCancelDownload: (id: number) =>
    ipcRenderer.invoke("installer:cancel-download", id),
  installerRetryDownload: (id: number) =>
    ipcRenderer.invoke("installer:retry-download", id),
  installerRemoveDownload: (id: number) =>
    ipcRenderer.invoke("installer:remove-download", id),
  installerGetDownloads: () =>
    ipcRenderer.invoke("installer:get-downloads"),
  installerClearCompleted: () =>
    ipcRenderer.invoke("installer:clear-completed"),
  installerImportCompleted: (id: number) =>
    ipcRenderer.invoke("installer:import-completed", id),
  installerProxyImage: (url: string) =>
    ipcRenderer.invoke("installer:proxy-image", url),
  onInstallerProgress: (callback: (progress: { id: number; current: number; total: number; chapterTitle: string; eta: number | null; status: string }) => void) =>
    subscribe("installer:download-progress", (_event, progress) => callback(progress)),

  // Updates
  checkForUpdates: () => ipcRenderer.invoke("update:check"),
  installUpdate: () => ipcRenderer.send("update:install"),
  onUpdateStatus: (
    callback: (event: { status: string; data?: unknown }) => void
  ) => {
    const handler = (_event: Electron.IpcRendererEvent, payload: { status: string; data?: unknown }) => callback(payload);
    ipcRenderer.on("update:status", handler);
    return () => { ipcRenderer.removeListener("update:status", handler); };
  },
});
