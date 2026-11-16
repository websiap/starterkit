import { api } from "./api";
import type { FileRecord } from "@/features/meals/types";

const MAX_SIDE = 2000;
/** Images this small and this light are uploaded untouched. */
const KEEP_BYTES = 2 * 1024 * 1024;

/**
 * Upload a recipe file. Big photos are re-encoded as JPEG no larger than 2000px so uploads stay small;
 * everything else goes up exactly as picked.
 */
export async function uploadFile(file: File): Promise<FileRecord> {
  const form = new FormData();
  form.append("file", file.type.startsWith("image/") ? await prepareImage(file) : file);
  return api.post<FileRecord>("/api/files", form);
}

async function prepareImage(file: File): Promise<File> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return file; // a format this browser cannot decode; the server and the model get the original
  }
  try {
    const small = Math.max(bitmap.width, bitmap.height) <= MAX_SIDE && file.size <= KEEP_BYTES;
    if (small || !canvasIsFaithful()) return file;
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
    return new File([blob], file.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" });
  } finally {
    bitmap.close();
  }
}

/**
 * Browsers with anti-fingerprinting (Brave, Firefox with resistFingerprinting, privacy extensions) add noise
 * to canvas pixels, which turns a re-encoded photo into stripes. Draw a flat colour and read it back: if the
 * pixels differ, the canvas cannot be trusted and the original file is uploaded instead.
 */
function canvasIsFaithful(): boolean {
  try {
    const context = new OffscreenCanvas(16, 16).getContext("2d");
    if (!context) return false;
    context.fillStyle = "rgb(37, 99, 171)";
    context.fillRect(0, 0, 16, 16);
    const pixels = context.getImageData(0, 0, 16, 16).data;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] !== 37 || pixels[i + 1] !== 99 || pixels[i + 2] !== 171 || pixels[i + 3] !== 255) return false;
    }
    return true;
  } catch {
    return false;
  }
}
