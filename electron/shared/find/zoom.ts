/** Zoom and pan for the reader's image viewer (find stream). PURE. */

export interface Size { w: number; h: number }
/** `scale` 1 = the image at its fitted size; `x`/`y` move its centre from the stage's centre, in px. */
export interface View { scale: number; x: number; y: number }

export const FIT: View = { scale: 1, x: 0, y: 0 };
export const MAX_SCALE = 8;

/** Size of the image fitted into the stage. Small images grow to at most twice their own size. */
export function fittedSize(image: Size, stage: Size): Size {
  if (!(image.w > 0 && image.h > 0 && stage.w > 0 && stage.h > 0)) return { w: 0, h: 0 };
  const k = Math.min(stage.w / image.w, stage.h / image.h, 2);
  return { w: image.w * k, h: image.h * k };
}

/** Keep the image covering the stage where it is larger than it, and centred where it isn't. */
export function clampView(v: View, fitted: Size, stage: Size): View {
  const scale = Math.min(MAX_SCALE, Math.max(1, v.scale));
  const limit = (size: number, room: number) => Math.max(0, (size * scale - room) / 2);
  const mx = limit(fitted.w, stage.w);
  const my = limit(fitted.h, stage.h);
  return { scale, x: Math.min(mx, Math.max(-mx, v.x)) || 0, y: Math.min(my, Math.max(-my, v.y)) || 0 };
}

/** Zoom by `factor`, keeping the image point under `at` (from the stage's centre) where it is. */
export function zoomAt(v: View, factor: number, at: { x: number; y: number }, fitted: Size, stage: Size): View {
  const scale = Math.min(MAX_SCALE, Math.max(1, v.scale * factor));
  const k = scale / v.scale;
  return clampView({ scale, x: at.x - (at.x - v.x) * k, y: at.y - (at.y - v.y) * k }, fitted, stage);
}
