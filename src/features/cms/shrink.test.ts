// Shrinking a picture in the browser before upload (PLAN 10.7): which files are left alone, and that the original goes
// up whenever shrinking fails or gains nothing. The drawing itself needs a browser and is stood in for here.
import { describe, expect, it } from 'vitest'
import { asItIs, shrink, shrunkSize, type Decoder } from '@/features/cms/admin/media/shrink'

const ascii = (text: string) => [...text].map(char => char.charCodeAt(0))
const chunk = (name: string, length = 0) => [0, 0, 0, length, ...ascii(name), ...Array<number>(length + 4).fill(0)]
const PNG_HEAD = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
const png = (...names: string[]) => new Uint8Array([...PNG_HEAD, ...names.flatMap(name => chunk(name, 4))])
const webp = (flags: number) => new Uint8Array([...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8X'), 10, 0, 0, 0, flags, 0, 0, 0, 0, 0, 0, 0, 0, 0])
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, ...Array<number>(1000).fill(1)])

const file = (bytes: Uint8Array, name: string, type: string) => new File([bytes as BlobPart], name, { type })
/** A browser that decodes to `width` × `height` and encodes to `size` bytes of `as` (the type asked for, unless given). */
function browser(width: number, height: number, size: number | null, as?: string) {
  const drawn: [number, number, string][] = []
  let closed = 0
  const decode: Decoder = async () => ({
    width, height,
    draw: async (w, h, type) => { drawn.push([w, h, type]); return size === null ? null : new Blob([new Uint8Array(size)], { type: as ?? type }) },
    close: () => { closed++ },
  })
  return { decode, drawn, closed: () => closed }
}

describe('which pictures are left alone', () => {
  it('any GIF, and an animation in any other format', () => {
    expect(asItIs(new Uint8Array(ascii('GIF89a')))).toBe(true)
    expect(asItIs(png('IHDR', 'acTL', 'IDAT'))).toBe(true)
    expect(asItIs(png('IHDR', 'iCCP', 'IDAT'))).toBe(false)
    expect(asItIs(webp(0x02))).toBe(true)
    expect(asItIs(webp(0x10))).toBe(false)
    expect(asItIs(new Uint8Array([0, 0, 0, 24, ...ascii('ftypavis')]))).toBe(true)
    expect(asItIs(new Uint8Array([0, 0, 0, 24, ...ascii('ftypavif')]))).toBe(false)
    expect(asItIs(JPEG)).toBe(false)
    expect(asItIs(new Uint8Array(ascii('<svg></svg>')))).toBe(true)
  })

  it('and one whose longest side is 1600 already', () => {
    expect(shrunkSize(1600, 900)).toBeNull()
    expect(shrunkSize(4032, 3024)).toEqual([1600, 1200])
    expect(shrunkSize(3024, 4032)).toEqual([1200, 1600])
    expect(shrunkSize(10_000, 3)).toEqual([1600, 1])
  })
})

describe('shrinking', () => {
  it('draws a large photo at 1600 pixels in its own format, under its own name', async () => {
    const codec = browser(4032, 3024, 300)
    const small = await shrink(file(JPEG, 'kopi.jpg', 'image/jpeg'), codec.decode)
    expect([small.name, small.type, small.size, codec.drawn, codec.closed()]).toEqual(['kopi.jpg', 'image/jpeg', 300, [[1600, 1200, 'image/jpeg']], 1])
  })

  it('keeps a format that has transparency, and names the file after what the browser could write', async () => {
    const kept = browser(2000, 2000, 10)
    await shrink(file(png('IHDR', 'IDAT'), 'logo.png', 'image/png'), kept.decode)
    expect(kept.drawn).toEqual([[1600, 1600, 'image/png']])
    // AVIF cannot be written: WebP, which keeps transparency, and PNG from a browser that cannot write WebP.
    const avif = new Uint8Array([0, 0, 0, 24, ...ascii('ftypavif'), ...Array<number>(100).fill(0)])
    const other = browser(2000, 1000, 10)
    const out = await shrink(file(avif, 'foto.avif', 'image/avif'), other.decode)
    expect([out.name, out.type, other.drawn[0]![2]]).toEqual(['foto.webp', 'image/webp', 'image/webp'])
    const safari = await shrink(file(webp(0), 'foto.webp', 'image/webp'), browser(2000, 1000, 10, 'image/png').decode)
    expect([safari.name, safari.type]).toEqual(['foto.png', 'image/png'])
  })

  it('sends the original when there is nothing to gain or something fails', async () => {
    const original = file(JPEG, 'kopi.jpg', 'image/jpeg')
    const broken: Decoder = async () => { throw new Error('tidak bisa dibaca') }
    for (const decode of [browser(800, 600, 1).decode, browser(4000, 3000, null).decode, browser(4000, 3000, JPEG.length).decode, browser(4000, 3000, 0).decode, broken]) {
      expect(await shrink(original, decode)).toBe(original)
    }
    const animation = file(new Uint8Array(ascii('GIF89a-------')), 'a.gif', 'image/gif')
    expect(await shrink(animation, browser(4000, 3000, 1).decode)).toBe(animation)
  })
})
