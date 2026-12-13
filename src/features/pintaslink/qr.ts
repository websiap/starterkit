// QR codes of short links, as SVG and PNG. Pure: the pages draw them in the browser, the tests read them back.
// The PNG is written byte by byte because some privacy browsers alter canvas pixels, and a wrong module can make a
// printed code unreadable.
import { encode } from 'uqr'
import type { QrStyle } from './contract'

/** What the code holds: the short link with the mark of a scan (a bare `q`), so scans count apart from clicks. */
export const qrContent = (base: string, code: string) => `${base}/${code}?q`

export const PNG_SIZES = [512, 1024, 2048] as const

const modules = (text: string, style: QrStyle) => encode(text, { ecc: style.ecc, border: style.margin })

export function qrSvg(text: string, style: QrStyle): string {
  const { size, data } = modules(text, style)
  // One path with a bar per horizontal run: small, and no hairlines between neighbouring modules.
  let path = ''
  data.forEach((row, y) => {
    for (let x = 0; x < size; x++) {
      if (!row[x]) continue
      const start = x
      while (row[x + 1]) x++
      path += `M${start} ${y}h${x - start + 1}v1h-${x - start + 1}z`
    }
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges"><rect width="${size}" height="${size}" fill="${style.bg}"/><path fill="${style.fg}" d="${path}"/></svg>`
}

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, data.length)
  out.set(new TextEncoder().encode(type), 4)
  out.set(data, 8)
  let crc = 0xffffffff
  for (const byte of out.subarray(4, 8 + data.length)) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8)
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0)
  return out
}

const rgb = (color: string) => [1, 3, 5].map(at => parseInt(color.slice(at, at + 2), 16))

/** A square PNG exactly `pixels` wide: whole pixels per module, what is left over goes to the edges. */
export async function qrPng(text: string, style: QrStyle, pixels: number): Promise<Uint8Array<ArrayBuffer>> {
  const { size, data } = modules(text, style)
  const scale = Math.floor(pixels / size)
  if (scale < 1) throw new Error('The PNG is smaller than the QR code.')
  const edge = Math.floor((pixels - size * scale) / 2)
  // 8-bit palette: 0 is the background, 1 the code. Each row starts with filter type 0.
  const raw = new Uint8Array((pixels + 1) * pixels)
  for (let y = 0; y < size * scale; y++) {
    const row = data[Math.floor(y / scale)]!
    const start = (y + edge) * (pixels + 1) + 1 + edge
    for (let x = 0; x < size * scale; x++) if (row[Math.floor(x / scale)]) raw[start + x] = 1
  }
  const header = new Uint8Array(13)
  const view = new DataView(header.buffer)
  view.setUint32(0, pixels)
  view.setUint32(4, pixels)
  header.set([8, 3, 0, 0, 0], 8) // bit depth 8, palette, deflate, adaptive filtering, no interlace
  const packed = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer())
  const parts = [Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), chunk('IHDR', header),
    chunk('PLTE', Uint8Array.from([...rgb(style.bg), ...rgb(style.fg)])), chunk('IDAT', packed), chunk('IEND', new Uint8Array())]
  const png = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let offset = 0
  for (const part of parts) { png.set(part, offset); offset += part.length }
  return png
}
