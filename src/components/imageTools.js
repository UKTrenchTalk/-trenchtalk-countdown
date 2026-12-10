// TC-44: helpers for chat images.
// - Cloudinary delivery URLs get a size-limited, auto-format/quality variant for thumbnails and the viewer
//   (the stored URL is untouched and is what "Open original" / Download use).
// - New uploads carry their pixel size in the URL fragment (#tt=WxH). Browsers never send the fragment, the
//   Firestore rules only check the URL prefix, and it lets the chat reserve the exact box before the image loads,
//   so nothing jumps while you scroll.
// - Big photos are resized/re-encoded on the phone before upload (faster sends, less data).

const UPLOAD_SEG = "/image/upload/";

export function imageDims(url) {
  const m = /#(?:.*&)?tt=(\d{1,5})x(\d{1,5})/.exec(String(url || ""));
  if (!m) return null;
  const w = Number(m[1]), h = Number(m[2]);
  return w > 0 && h > 0 ? { w, h } : null;
}
export const withDims = (url, w, h) => (w > 0 && h > 0 ? `${String(url).split("#")[0]}#tt=${Math.round(w)}x${Math.round(h)}` : url);
export const stripHash = (url) => String(url || "").split("#")[0];

/** Size-limited Cloudinary variant (c_limit never upscales or crops). Non-Cloudinary URLs pass through. */
export function cloudinaryVariant(url, max = 720) {
  const clean = stripHash(url);
  const i = clean.indexOf(UPLOAD_SEG);
  if (!/^https:\/\/res\.cloudinary\.com\//.test(clean) || i < 0) return clean;
  const rest = clean.slice(i + UPLOAD_SEG.length);
  if (/^(c_|w_|h_|q_|f_|t_)/.test(rest)) return clean; // already transformed
  return `${clean.slice(0, i + UPLOAD_SEG.length)}c_limit,w_${max},h_${max},q_auto,f_auto/${rest}`;
}

const COMPRESSIBLE = /^image\/(jpeg|jpg|png|webp|heic|heif|avif|bmp)$/i;
/**
 * Resize + re-encode a picked photo when it is big. GIFs (animation) and small files are left alone.
 * Returns { file, width, height } (width/height of what will be uploaded, when known).
 */
export async function prepareImage(file, { maxEdge = 2048, maxBytes = 1.5 * 1024 * 1024, quality = 0.85 } = {}) {
  let bitmap = null;
  try {
    if (typeof createImageBitmap !== "function") return { file };
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => createImageBitmap(file));
    const { width, height } = bitmap;
    const scale = Math.min(1, maxEdge / Math.max(width, height));
    if (!COMPRESSIBLE.test(file.type || "") || (scale === 1 && file.size <= maxBytes)) return { file, width, height };
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    const canvas = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(w, h) : Object.assign(document.createElement("canvas"), { width: w, height: h });
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bitmap, 0, 0, w, h);
    const type = /png/i.test(file.type) && file.size < 4 * 1024 * 1024 ? "image/webp" : "image/jpeg";
    const blob = canvas.convertToBlob
      ? await canvas.convertToBlob({ type, quality })
      : await new Promise(res => canvas.toBlob(res, type, quality));
    if (!blob || blob.size >= file.size) return { file, width, height };
    const name = `${(file.name || "photo").replace(/\.[^.]+$/, "")}.${type === "image/webp" ? "webp" : "jpg"}`;
    return { file: new File([blob], name, { type, lastModified: Date.now() }), width: w, height: h };
  } catch {
    return { file };
  } finally {
    bitmap?.close?.();
  }
}
