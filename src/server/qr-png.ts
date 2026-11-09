import { encode } from 'uqr'

// Renders a QR code as a PNG on the server. Payers save or forward this image to pay from the same phone,
// so it must be exact: a browser canvas is not used, because privacy-hardened browsers randomize canvas
// pixels and a single wrong module can make the code unreadable or the amount wrong.

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

function crc32(bytes: Uint8Array) {
  let crc = 0xffffffff
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array) {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(new TextEncoder().encode(type), 4)
  out.set(data, 8)
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)))
  return out
}

/** zlib-wrapped deflate, as PNG's IDAT requires ('deflate' in CompressionStream is the zlib format). */
async function zlib(bytes: Uint8Array<ArrayBuffer>) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/**
 * PNG of `text` as a QR code: 8-bit grayscale, `scale` pixels per module, a quiet zone of `border`
 * modules (the QR spec asks for 4), error correction M.
 */
export async function qrPng(text: string, { scale = 8, border = 4 } = {}) {
  const { size, data } = encode(text, { ecc: 'M', border })
  const width = size * scale
  const raw = new Uint8Array((width + 1) * width)
  for (let y = 0; y < width; y++) {
    const row = data[Math.floor(y / scale)]!
    const start = y * (width + 1) // each row starts with filter type 0 (none)
    for (let x = 0; x < width; x++) raw[start + 1 + x] = row[Math.floor(x / scale)] ? 0 : 255
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, width)
  view.setUint32(4, width)
  header.set([8, 0, 0, 0, 0], 8) // bit depth 8, grayscale, deflate, adaptive filtering, no interlace
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', await zlib(raw)), chunk('IEND', new Uint8Array())]
  const png = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) { png.set(part, offset); offset += part.length }
  return png
}
