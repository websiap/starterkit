import { describe, expect, it } from 'vitest'
import jsQR from 'jsqr'
import { decode } from 'fast-png'
import { qrPng } from '@/features/gb/qr-png'
import { pngToRgba } from '@/features/gb/merchants/app/qr-image'
import { buildDynamicQris } from '@/features/gb/qris/emv'
import { STATIC_QRIS } from './testing'

describe('qrPng', () => {
  it('renders a PNG that decodes back to the exact QRIS payload, with a white quiet zone', async () => {
    const payload = buildDynamicQris(STATIC_QRIS, 86550)
    const png = await qrPng(payload)
    expect([...png.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const image = pngToRgba(decode(png))
    expect(image.width).toBe(image.height)
    expect(jsQR(image.data, image.width, image.height)?.data).toBe(payload)
    // The first 4 modules (8 px each) on every side are white: the border is part of the image.
    const white = (x: number, y: number) => image.data[(y * image.width + x) * 4] === 255
    for (let i = 0; i < image.width; i += 7) expect([white(i, 0), white(0, i), white(i, 31), white(31, i), white(image.width - 1, i)]).toEqual([true, true, true, true, true])
    expect(white(32, 32)).toBe(false) // top-left finder pattern starts right after the quiet zone
  })
})
