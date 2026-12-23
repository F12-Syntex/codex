/** Comic pages as pictures a model can read: cut and scaled with Electron's image decoder. */

import { nativeImage } from "electron";
import { pageParts, partScale } from "../shared/comic/page-parts";
import { comicPageFile } from "./comic-store";

/** Largest file sent as it is, when Electron can't decode the format (WebP, GIF). */
const MAX_RAW_BYTES = 12 * 1024 * 1024;

export async function comicPageImages(filePath: string, page: number): Promise<string[]> {
  const { body, mime } = await comicPageFile(filePath, page);
  const image = nativeImage.createFromBuffer(body);
  if (image.isEmpty()) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(mime) || body.length > MAX_RAW_BYTES) throw new Error(`comic: can't prepare ${mime}`);
    return [`data:${mime};base64,${body.toString("base64")}`];
  }
  const { width, height } = image.getSize();
  return pageParts(width, height).map((part) => {
    const scale = partScale(part);
    const cut = image.crop(part);
    const sized = scale < 1 ? cut.resize({ width: Math.max(1, Math.round(part.width * scale)), quality: "best" }) : cut;
    return `data:image/jpeg;base64,${sized.toJPEG(85).toString("base64")}`;
  });
}
