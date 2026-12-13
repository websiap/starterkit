import jsQR from 'jsqr'
import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'
import { parseQrStyle, QR_DEFAULT, type Link, type QrStyle } from './contract'
import { qrContent, qrPng, qrSvg } from './qr'

const TEXT = qrContent('https://go.contoh.id', 'promo-akhir-tahun')
const BLUE: QrStyle = { fg: '#1e3a8a', bg: '#fef3c7', margin: 4, ecc: 'H' }

/** Reads a PNG written by qrPng back into RGBA pixels. */
async function pixelsOf(png: Uint8Array<ArrayBuffer>) {
  const view = new DataView(png.buffer)
  const chunks: Record<string, Uint8Array<ArrayBuffer>> = {}
  for (let at = 8; at < png.length;) {
    const length = view.getUint32(at)
    chunks[new TextDecoder().decode(png.subarray(at + 4, at + 8))] = png.slice(at + 8, at + 8 + length)
    at += 12 + length
  }
  const width = new DataView(chunks.IHDR!.buffer).getUint32(0)
  const raw = new Uint8Array(await new Response(new Blob([chunks.IDAT!]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())
  const rgba = new Uint8ClampedArray(width * width * 4)
  for (let y = 0; y < width; y++) for (let x = 0; x < width; x++) {
    const index = raw[y * (width + 1) + 1 + x]!
    rgba.set([...chunks.PLTE!.subarray(index * 3, index * 3 + 3), 255], (y * width + x) * 4)
  }
  return { width, rgba }
}

describe('QR codes', () => {
  it.each([['default', QR_DEFAULT], ['coloured', BLUE]])('writes a PNG a reader understands: %s', async (_, style) => {
    const { width, rgba } = await pixelsOf(await qrPng(TEXT, style, 512))
    expect(width).toBe(512)
    expect(jsQR(rgba, width, width)?.data).toBe('https://go.contoh.id/promo-akhir-tahun?q')
    expect([...rgba.subarray(0, 3)].map(v => v.toString(16).padStart(2, '0')).join('')).toBe(style.bg.slice(1))
  })

  it('draws the same modules in the SVG', () => {
    const svg = qrSvg(TEXT, BLUE)
    const size = Number(/viewBox="0 0 (\d+)/.exec(svg)![1])
    const scale = 6
    const width = size * scale
    const rgba = new Uint8ClampedArray(width * width * 4).fill(255)
    for (const [, x, y, run] of svg.matchAll(/M(\d+) (\d+)h(\d+)v1h-\d+z/g)) {
      for (let py = 0; py < scale; py++) for (let px = 0; px < Number(run) * scale; px++) rgba.set([0, 0, 0], ((Number(y) * scale + py) * width + Number(x) * scale + px) * 4)
    }
    expect(jsQR(rgba, width, width)?.data).toBe(TEXT)
    expect(svg).toContain('fill="#1e3a8a"')
  })

  it('refuses styles a camera would miss', () => {
    expect(parseQrStyle({ ...BLUE, fg: '#1E3A8A' })).toEqual({ ok: true, value: BLUE })
    for (const bad of [{ fg: '#ffffff', bg: '#000000' }, { fg: '#888888' }, { fg: 'red' }, { fg: '#000000"/><script>' }, { margin: 11 }, { margin: 1.5 }, { ecc: 'X' }]) {
      expect(parseQrStyle({ ...QR_DEFAULT, ...bad }).ok, JSON.stringify(bad)).toBe(false)
    }
  })

  it('keeps a style per link', async () => {
    const { cookie } = await bootstrapAdmin()
    const link = await (await call('/api/pintaslink/links', { method: 'POST', cookie, body: { destination: 'example.org' } })).json<Link>()
    expect(link.qr).toEqual(QR_DEFAULT)
    const path = `/api/pintaslink/links/${link.id}`
    expect(await (await call(path, { method: 'PATCH', cookie, body: { qr: BLUE } })).json()).toMatchObject({ qr: BLUE, destination: link.destination })
    expect((await call(path, { method: 'PATCH', cookie, body: { qr: { ...BLUE, fg: '#ffffff' } } })).status).toBe(400)
    expect(await (await call(path, { method: 'PATCH', cookie, body: { title: 'Baru' } })).json()).toMatchObject({ qr: BLUE, title: 'Baru' })
  })
})
