/** Discover in the main process: the sites, the downloads, and the messages the window sends. */

import path from "path";
import { app, BrowserWindow, net, type IpcMain } from "electron";
import { imageMime } from "../book/image-info";
import { addDownload, getDownload, getDownloads, removeDownload, updateDownloadProgress, updateDownloadStatus } from "../database";
import { isWebUrl } from "../url-guard";
import { DownloadManager } from "./downloads";
import { PartStore } from "./parts";
import { PoliteFetcher } from "./polite-fetch";
import { SITES, siteById } from "./sites";
import type { DownloadProgressEvent, NovelInfo } from "./types";

/** Covers asked for at once. */
const IMAGES_AT_ONCE = 6;

export function registerDiscover(ipc: IpcMain, onBook: (file: string, filled: number[]) => Promise<void>): DownloadManager {
  const fetcher = new PoliteFetcher({
    fetch: (url, init) => net.fetch(url, init),
    userAgent: `Codex/${app.getVersion()} (desktop reader)`,
  });
  const data = app.getPath("userData");
  const downloads = new DownloadManager({
    store: { add: addDownload, get: getDownload, list: getDownloads, progress: updateDownloadProgress, status: updateDownloadStatus, remove: removeDownload },
    parts: new PartStore(path.join(data, "downloads", "parts")),
    fetcher,
    booksDir: path.join(data, "downloads"),
    onBook,
    tell: (e: DownloadProgressEvent) => {
      for (const win of BrowserWindow.getAllWindows()) if (!win.isDestroyed()) win.webContents.send("installer:download-progress", e);
    },
  });

  let busy = 0;
  const waiting: (() => void)[] = [];
  const image = async (url: string): Promise<string> => {
    if (!isWebUrl(url)) return "";
    if (busy >= IMAGES_AT_ONCE) await new Promise<void>((go) => waiting.push(go));
    busy++;
    try {
      const bytes = await fetcher.file(url, "The site");
      const mime = imageMime(bytes);
      return mime.startsWith("image/") ? `data:${mime};base64,${bytes.toString("base64")}` : "";
    } catch {
      return "";
    } finally {
      busy--;
      waiting.shift()?.();
    }
  };

  ipc.handle("installer:sources", () => SITES.map(({ id, name, url, searches }) => ({ id, name, url, searches })));
  ipc.handle("installer:search", (_e, sourceId: string, keyword: string, page: number) => {
    const site = siteById(sourceId);
    return site.search(keyword, Math.max(1, Math.floor(page) || 1), (url) => fetcher.page(url, site.name));
  });
  ipc.handle("installer:novel-info", (_e, sourceId: string, url: string) => {
    const site = siteById(sourceId);
    const address = site.address(url);
    if (!address) throw new Error(`This isn't a page on ${site.name}.`);
    return site.novel(address, (u) => fetcher.page(u, site.name));
  });
  ipc.handle("installer:queue-download", (_e, sourceId: string, novel: NovelInfo) => downloads.queue(siteById(sourceId).id, novel));
  ipc.handle("installer:cancel-download", (_e, id: number) => downloads.cancel(id));
  ipc.handle("installer:retry-download", (_e, id: number) => downloads.retry(id));
  ipc.handle("installer:remove-download", (_e, id: number) => downloads.remove(id));
  ipc.handle("installer:get-downloads", () => getDownloads());
  ipc.handle("installer:clear-completed", () => downloads.clearFinished());
  ipc.handle("installer:proxy-image", (_e, url: string) => image(url));
  return downloads;
}
