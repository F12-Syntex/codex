/** Uncompressed speech (WAV or raw 16-bit samples) → mono mp3, small enough to keep. */

import type { WasmMediaEncoder } from "wasm-media-encoders";
import { AIError } from "../ai/errors";

export interface Pcm {
  sampleRate: number;
  /** Mono, -1 to 1. */
  samples: Float32Array;
}

const KBPS = 64;
/** Encoded per turn of the event loop, so a long passage doesn't hold up the app. */
const SLICE_SECONDS = 10;

const unplayable = (what: string) => new AIError("bad_request", `This voice returned ${what} audio, which can't be played. Try another voice.`, { retryable: false });

function mono(bytes: Buffer, channels: number): Float32Array {
  const frames = Math.floor(bytes.length / 2 / channels);
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += bytes.readInt16LE((i * channels + c) * 2);
    out[i] = sum / channels / 32768;
  }
  return out;
}

export function pcmFrom(bytes: Buffer, mime: string): Pcm {
  if (bytes.toString("latin1", 0, 4) !== "RIFF") {
    if (!/^audio\/(l16|pcm)/i.test(mime)) throw unplayable(mime || "unknown");
    return { sampleRate: Number(/rate=(\d+)/i.exec(mime)?.[1] ?? 24_000), samples: mono(bytes, Number(/channels=(\d+)/i.exec(mime)?.[1] ?? 1)) };
  }
  let channels = 1, sampleRate = 24_000, readable = false;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = bytes.toString("latin1", at, at + 4);
    const size = bytes.readUInt32LE(at + 4);
    const from = at + 8;
    if (id === "fmt ") {
      channels = bytes.readUInt16LE(from + 2) || 1;
      sampleRate = bytes.readUInt32LE(from + 4);
      readable = [1, 0xfffe].includes(bytes.readUInt16LE(from)) && bytes.readUInt16LE(from + 14) === 16;
    } else if (id === "data") {
      if (!readable) break;
      // Streamed files don't know their length: `subarray` stops at the end of what there is.
      return { sampleRate, samples: mono(bytes.subarray(from, from + size), channels) };
    }
    at = from + size + (size % 2);
  }
  throw unplayable("WAV");
}

let encoder: Promise<WasmMediaEncoder<"audio/mpeg">> | null = null;
/** One encoder, one job at a time. */
let queue: Promise<unknown> = Promise.resolve();

export function toMp3(pcm: Pcm): Promise<Buffer> {
  const job = queue.then(async () => {
    encoder ??= import("wasm-media-encoders").then((m) => m.createMp3Encoder());
    const enc = await encoder;
    enc.configure({ sampleRate: pcm.sampleRate as 24_000, channels: 1, bitrate: KBPS });
    const out: Buffer[] = [];
    const slice = pcm.sampleRate * SLICE_SECONDS;
    for (let at = 0; at < pcm.samples.length; at += slice) {
      out.push(Buffer.from(enc.encode([pcm.samples.subarray(at, at + slice)]))); // copies: the encoder reuses its memory
      await new Promise((r) => setImmediate(r));
    }
    out.push(Buffer.from(enc.finalize()));
    return Buffer.concat(out);
  });
  queue = job.catch(() => { encoder = null; });
  return job;
}
