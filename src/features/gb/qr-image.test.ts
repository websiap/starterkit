import { describe, expect, it } from 'vitest'
import { pngToRgba } from '@/features/gb/merchants/app/qr-image'

/** RGBA pixels as [r, g, b, a] tuples, for readable expectations. */
const pixels = (data: Uint8ClampedArray) => Array.from({ length: data.length / 4 }, (_, i) => [...data.slice(i * 4, i * 4 + 4)])

describe('pngToRgba', () => {
  it('unpacks 1-bit grayscale rows that do not end on a byte boundary', () => {
    // 10 px wide: each row takes 2 bytes, the last 6 bits are padding.
    const data = new Uint8Array([0b10110000, 0b01_000000, 0b00000000, 0b11_000000])
    const { width, height, data: rgba } = pngToRgba({ width: 10, height: 2, depth: 1, channels: 1, data })
    expect([width, height]).toEqual([10, 2])
    const row = (y: number) => pixels(rgba).slice(y * 10, y * 10 + 10).map(p => p[0] === 255 ? 1 : 0)
    expect(row(0)).toEqual([1, 0, 1, 1, 0, 0, 0, 0, 0, 1])
    expect(row(1)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 1, 1])
  })

  it('maps 2-bit palette indices to colors, with tRNS transparency', () => {
    const palette = [[0, 0, 0], [255, 255, 255], [255, 0, 0]]
    const data = new Uint8Array([0b00_01_10_00])
    expect(pixels(pngToRgba({ width: 4, height: 1, depth: 2, channels: 1, data, palette, transparency: new Uint16Array([255, 255, 0]) }).data))
      .toEqual([[0, 0, 0, 255], [255, 255, 255, 255], [255, 0, 0, 0], [0, 0, 0, 255]])
  })

  it('reduces 16-bit samples and keeps gray+alpha', () => {
    expect(pixels(pngToRgba({ width: 2, height: 1, depth: 16, channels: 1, data: new Uint16Array([0xffff, 0x0100]) }).data))
      .toEqual([[255, 255, 255, 255], [1, 1, 1, 255]])
    expect(pixels(pngToRgba({ width: 2, height: 1, depth: 8, channels: 2, data: new Uint8Array([10, 128, 200, 255]) }).data))
      .toEqual([[10, 10, 10, 128], [200, 200, 200, 255]])
  })

  it('scales 2- and 4-bit grayscale to the full 0–255 range', () => {
    expect(pixels(pngToRgba({ width: 4, height: 1, depth: 2, channels: 1, data: new Uint8Array([0b00_01_10_11]) }).data).map(p => p[0]))
      .toEqual([0, 85, 170, 255])
    expect(pixels(pngToRgba({ width: 2, height: 1, depth: 4, channels: 1, data: new Uint8Array([0x0f]) }).data).map(p => p[0]))
      .toEqual([0, 255])
  })
})
