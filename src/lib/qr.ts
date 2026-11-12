// The browser build has no Node imports, so it also bundles for the Worker (SSR).
import QRCodeLib from "qrcode/lib/browser";

/** Same error correction and quiet zone as the api.qrserver.com images the gate used to load. */
const OPTIONS = { errorCorrectionLevel: "L" as const, margin: 1 };

/** QR code as an SVG data URL, built synchronously so it also renders on the server. */
export function qrSvgDataUrl(data: string): string {
  const qr = QRCodeLib.create(data, { errorCorrectionLevel: OPTIONS.errorCorrectionLevel });
  const n = qr.modules.size;
  const m = OPTIONS.margin;
  const size = n + m * 2;
  let path = "";
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      if (qr.modules.get(x, y)) path += `M${x + m} ${y + m}h1v1h-1z`;
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

/** Saves the QR code as a 300×300 PNG. */
export async function downloadQrPng(data: string, filename: string): Promise<void> {
  const url = await QRCodeLib.toDataURL(data, { ...OPTIONS, width: 300 });
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
