// Reads a QR code from an image file in the browser. The image never leaves the device.
//
// Order of attempts:
//  1. The browser's BarcodeDetector (Chrome, Android), when it reads QR codes.
//  2. JPEG and PNG decoded in JavaScript (jpeg-js, fast-png), then jsQR. This avoids reading pixels back from a
//     canvas, which privacy-hardened browsers block or randomize without an error (Firefox fingerprinting
//     protection with +AllTargets, LibreWolf, Tor Browser): jsQR would then only see a blank image.
//  3. Any other format through a canvas, then jsQR. If canvas readback is tampered with, say so instead of "not found".
// The decoders and jsQR are loaded only when an image is read.

const MAX_FILE_BYTES = 10 * 1024 * 1024
/** Photos of a sticker are large and noisy; try a few sizes, smallest last (often decodes blurry photos). */
const SIZES = [1600, 1000, 600]

type Rgba = { data: Uint8ClampedArray; width: number; height: number }

type Detector = { detect(source: ImageBitmapSource): Promise<{ rawValue: string }[]> }
type DetectorConstructor = { new (options: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> }

/** The browser's own detector when it supports QR codes. */
async function nativeDetector(): Promise<Detector | null> {
  const Native = (globalThis as { BarcodeDetector?: DetectorConstructor }).BarcodeDetector
  if (!Native) return null
  try {
    const formats = await Native.getSupportedFormats?.()
    return formats && !formats.includes('qr_code') ? null : new Native({ formats: ['qr_code'] })
  } catch { return null }
}

const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff
const isPng = (b: Uint8Array) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47

/** Decodes JPEG or PNG bytes to RGBA without a canvas; null for other formats. */
async function decodeWithoutCanvas(bytes: Uint8Array): Promise<Rgba | null> {
  if (isJpeg(bytes)) {
    // jpeg-js is CommonJS: depending on the bundler, decode is a named export or sits on default.
    const jpeg = await import('jpeg-js') as typeof import('jpeg-js') & { default?: typeof import('jpeg-js') }
    const decode = jpeg.decode ?? jpeg.default!.decode
    const image = decode(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 100, maxMemoryUsageInMB: 1024 })
    return { data: new Uint8ClampedArray(image.data.buffer, image.data.byteOffset, image.data.byteLength), width: image.width, height: image.height }
  }
  if (isPng(bytes)) {
    const { decode } = await import('fast-png')
    return pngToRgba(decode(bytes))
  }
  return null
}

type Png = { width: number; height: number; depth: number; channels: number; data: Uint8Array | Uint8ClampedArray | Uint16Array; palette?: number[][]; transparency?: Uint16Array }

/**
 * fast-png returns samples as stored: bit-packed rows for depths below 8, palette indices for indexed images,
 * 16-bit samples as Uint16Array. This expands any of them to 8-bit RGBA.
 */
export function pngToRgba(png: Png): Rgba {
  const { width, height, depth, channels, data, palette } = png
  const out = new Uint8ClampedArray(width * height * 4)
  const rowBytes = Math.ceil((width * channels * depth) / 8)
  const max = depth >= 8 ? 255 : (1 << depth) - 1
  const sample = (row: number, index: number) => {
    if (depth === 16) return (data as Uint16Array)[row * width * channels + index]! >> 8
    if (depth === 8) return data[row * rowBytes + index]!
    const bit = index * depth
    return (data[row * rowBytes + (bit >> 3)]! >> (8 - depth - (bit & 7))) & max
  }
  const scale = (value: number) => (palette || depth >= 8 ? value : Math.round((value * 255) / max))
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      const first = x * channels
      let r: number, g: number, b: number, a = 255
      if (palette) {
        const index = sample(y, first)
        const color = palette[index] ?? [255, 255, 255]
        ;[r, g, b] = [color[0]!, color[1]!, color[2]!]
        a = color[3] ?? png.transparency?.[index] ?? 255
      } else if (channels <= 2) {
        r = g = b = scale(sample(y, first))
        if (channels === 2) a = scale(sample(y, first + 1))
      } else {
        r = scale(sample(y, first)); g = scale(sample(y, first + 1)); b = scale(sample(y, first + 2))
        if (channels === 4) a = scale(sample(y, first + 3))
      }
      out[at] = r; out[at + 1] = g; out[at + 2] = b; out[at + 3] = a
    }
  }
  return { data: out, width, height }
}

/** Nearest-neighbour downscale to fit `max`, with transparency flattened onto white (QR modules on white). */
function fit(image: Rgba, max: number): Rgba {
  const ratio = Math.min(1, max / Math.max(image.width, image.height))
  const width = Math.max(1, Math.round(image.width * ratio))
  const height = Math.max(1, Math.round(image.height * ratio))
  const out = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    const sy = Math.min(image.height - 1, Math.floor(y / ratio))
    for (let x = 0; x < width; x++) {
      const sx = Math.min(image.width - 1, Math.floor(x / ratio))
      const from = (sy * image.width + sx) * 4
      const to = (y * width + x) * 4
      const alpha = image.data[from + 3]! / 255
      for (let c = 0; c < 3; c++) out[to + c] = image.data[from + c]! * alpha + 255 * (1 - alpha)
      out[to + 3] = 255
    }
  }
  return { data: out, width, height }
}

function fromCanvas(bitmap: ImageBitmap): Rgba {
  const canvas = document.createElement('canvas')
  canvas.width = bitmap.width
  canvas.height = bitmap.height
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) throw new Error('Browser tidak bisa membaca gambar.')
  context.drawImage(bitmap, 0, 0)
  const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height)
  return { data, width, height }
}

/**
 * True when the browser alters canvas readback (fingerprinting protection randomizes or blanks it without an
 * error): a known pattern drawn on a small canvas does not come back unchanged.
 */
function canvasTampered() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 8
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return true
  for (let i = 0; i < 64; i++) {
    context.fillStyle = (i * 7) % 3 === 0 ? '#000' : '#fff'
    context.fillRect(i % 8, Math.floor(i / 8), 1, 1)
  }
  const data = context.getImageData(0, 0, 8, 8).data
  for (let i = 0; i < 64; i++) {
    const expected = (i * 7) % 3 === 0 ? 0 : 255
    if (data[i * 4] !== expected || data[i * 4 + 1] !== expected || data[i * 4 + 2] !== expected) return true
  }
  return false
}

async function scan(image: Rgba) {
  const { default: jsQR } = await import('jsqr')
  for (const size of SIZES) {
    const fitted = fit(image, size)
    const found = jsQR(fitted.data, fitted.width, fitted.height, { inversionAttempts: 'attemptBoth' })?.data
    if (found) return found
  }
  return null
}

const NOT_FOUND = 'Kode QR tidak terbaca. Pakai gambar yang lebih tajam, atau potong supaya QR-nya memenuhi gambar.'

/** Returns the text of the first QR code in the image, or throws an Indonesian message. */
export async function readQrFromImage(file: File): Promise<string> {
  if (file.type && !file.type.startsWith('image/')) throw new Error('Pilih file gambar (PNG atau JPG). PDF belum didukung; ambil tangkapan layarnya.')
  if (file.size > MAX_FILE_BYTES) throw new Error('Gambar terlalu besar (maks. 10 MB).')
  const bytes = new Uint8Array(await file.arrayBuffer())

  const native = await nativeDetector()
  if (native) {
    try {
      const bitmap = await createImageBitmap(file)
      try {
        const found = (await native.detect(bitmap))[0]?.rawValue
        if (found) return found
      } finally { bitmap.close() }
    } catch { /* fall through to jsQR */ }
  }

  let decoded: Rgba | null = null
  try { decoded = await decodeWithoutCanvas(bytes) } catch { /* corrupt or unusual file: try the canvas */ }
  if (decoded) {
    const found = await scan(decoded)
    if (found) return found
    throw new Error(NOT_FOUND)
  }

  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { throw new Error('Gambar tidak bisa dibuka. Pakai PNG atau JPG.') }
  try {
    const image = fromCanvas(bitmap)
    const found = await scan(image)
    if (found) return found
    if (canvasTampered()) throw new Error('Browser ini mengacak pembacaan gambar (perlindungan sidik jari), jadi format ini tidak bisa dibaca. Pakai PNG atau JPG, atau tempel teks payload-nya.')
  } finally { bitmap.close() }
  throw new Error(NOT_FOUND)
}
