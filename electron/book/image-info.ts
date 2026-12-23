/** Image type and pixel size from the first bytes of a file (no decoding). */

export interface ImageSize { width: number; height: number }

export function imageMime(b: Buffer, name = ""): string {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return "image/jpeg";
  if (b.length > 8 && b.readUInt32BE(0) === 0x89504e47) return "image/png";
  const tag = b.toString("latin1", 0, 12);
  if (tag.startsWith("GIF8")) return "image/gif";
  if (tag.startsWith("RIFF") && tag.endsWith("WEBP")) return "image/webp";
  if (/^ftypavi[fs]/.test(tag.slice(4))) return "image/avif";
  if (tag.startsWith("BM")) return "image/bmp";
  if (/\.svg$/i.test(name)) return "image/svg+xml";
  return "application/octet-stream";
}

/** Null when the header is unknown or cut off; the page is then measured when it loads. */
export function imageSize(b: Buffer): ImageSize | null {
  try {
    const size = measure(b);
    return size && size.width > 0 && size.height > 0 ? size : null;
  } catch {
    return null; // header longer than the bytes we have
  }
}

function measure(b: Buffer): ImageSize | null {
  switch (imageMime(b)) {
    case "image/png":
      return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
    case "image/gif":
      return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
    case "image/bmp":
      return { width: Math.abs(b.readInt32LE(18)), height: Math.abs(b.readInt32LE(22)) };
    case "image/webp": {
      const kind = b.toString("latin1", 12, 16);
      if (kind === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
      if (kind === "VP8L") {
        const bits = b.readUInt32LE(21);
        return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
      }
      return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    }
    case "image/jpeg": {
      let p = 2;
      for (;;) {
        while (b.readUInt8(p) !== 0xff) p++;
        while (b.readUInt8(p) === 0xff) p++;
        const marker = b[p++];
        // SOF0–SOF15, except DHT (C4), JPG (C8) and DAC (CC)
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
          return { height: b.readUInt16BE(p + 3), width: b.readUInt16BE(p + 5) };
        }
        if (marker === 0xda || marker === 0xd9) return null;
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue; // no payload
        p += b.readUInt16BE(p);
      }
    }
    default:
      return null;
  }
}
