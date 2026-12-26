import { describe, expect, it } from 'vitest'
import { blockShows, readBlockData, readWindow } from './blocks'
import { parseVideo } from './video'
import { MESSAGES } from './contract'

const error = (result: { ok: boolean; error?: string }) => (result.ok ? null : result.error)

describe('link block (TC-04)', () => {
  it('needs a title and an http(s) address', async () => {
    expect(await readBlockData('link', { title: ' Kelas ', url: 'https://contoh.id/kelas' }))
      .toEqual({ ok: true, value: { title: 'Kelas', url: 'https://contoh.id/kelas', thumbnailKey: '', layout: 'default' } })
    expect(error(await readBlockData('link', { title: '', url: 'https://contoh.id' }))).toBe(MESSAGES.titleRequired)
    expect(error(await readBlockData('link', { title: 'x'.repeat(101), url: 'https://contoh.id' }))).toBe(MESSAGES.titleTooLong)
    for (const url of ['contoh.id', 'www.contoh.id', 'ftp://contoh.id', 'javascript:alert(1)', 'mailto:a@b.c', 'https://', 'https://a b.id', 'https://u:p@contoh.id', '', undefined, 42])
      expect(error(await readBlockData('link', { title: 'A', url })), String(url)).toBe(MESSAGES.url)
    expect(error(await readBlockData('link', { title: 'A', url: 'HTTP://contoh.id' }))).toBeNull()
  })

  it('takes a layout and a thumbnail key', async () => {
    expect(await readBlockData('link', { title: 'A', url: 'https://a.id', layout: 'besar', thumbnailKey: 'm-abababababababababababababababab.webp' }))
      .toMatchObject({ ok: true, value: { layout: 'besar', thumbnailKey: 'm-abababababababababababababababab.webp' } })
    expect(error(await readBlockData('link', { title: 'A', url: 'https://a.id', layout: 'kecil' }))).toBe(MESSAGES.layout)
    for (const thumbnailKey of ['../rahasia', 'd-' + 'ab'.repeat(16), 'm-' + 'ab'.repeat(16) + '.svg'])
      expect(error(await readBlockData('link', { title: 'A', url: 'https://a.id', thumbnailKey })), thumbnailKey).toBe(MESSAGES.imageRequired)
  })
})

describe('video block (TC-04)', () => {
  it('reads YouTube and TikTok addresses into an id', () => {
    expect(parseVideo('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10')).toEqual({ provider: 'youtube', videoId: 'dQw4w9WgXcQ' })
    expect(parseVideo('https://youtu.be/dQw4w9WgXcQ?si=abc')).toEqual({ provider: 'youtube', videoId: 'dQw4w9WgXcQ' })
    expect(parseVideo('https://m.youtube.com/shorts/dQw4w9WgXcQ')).toEqual({ provider: 'youtube', videoId: 'dQw4w9WgXcQ' })
    expect(parseVideo('https://www.youtube.com/embed/dQw4w9WgXcQ')).toEqual({ provider: 'youtube', videoId: 'dQw4w9WgXcQ' })
    expect(parseVideo('https://www.tiktok.com/@kios.rina/video/7301234567890123456?lang=id')).toEqual({ provider: 'tiktok', videoId: '7301234567890123456' })
  })

  it('refuses anything else with its message', async () => {
    for (const url of ['https://vimeo.com/76979871', 'https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ', 'https://www.youtube.com/watch?v=short',
      'https://www.youtube.com/channel/UC123', 'https://www.tiktok.com/@kios.rina', 'javascript:alert(1)', 'youtube.com/watch?v=dQw4w9WgXcQ', ''])
      expect(error(await readBlockData('video', { url })), url).toBe(MESSAGES.video)
    expect(await readBlockData('video', { url: ' https://youtu.be/dQw4w9WgXcQ ' }))
      .toEqual({ ok: true, value: { url: 'https://youtu.be/dQw4w9WgXcQ', provider: 'youtube', videoId: 'dQw4w9WgXcQ' } })
  })
})

describe('text block', () => {
  it('stores sanitized HTML and refuses empty text (TC-03)', async () => {
    expect(await readBlockData('text', { html: '<p onclick="x()" style="color:red">Halo</p><script>alert(1)</script>', color: '#1F2A24', background: '' }))
      .toEqual({ ok: true, value: { html: '<p style="color: red">Halo</p>', color: '#1f2a24', background: '' } })
    for (const html of ['', '<p> </p>', '<script>alert(1)</script>', '<iframe src="https://x.test"></iframe>', undefined])
      expect(error(await readBlockData('text', { html })), String(html)).toBe(MESSAGES.textRequired)
    expect(error(await readBlockData('text', { html: 'x'.repeat(50_001) }))).toBe(MESSAGES.textTooLong)
  })

  it('takes hex colours only', async () => {
    for (const color of ['red', '#12345', 'rgb(0,0,0)', '#ggg'])
      expect(error(await readBlockData('text', { html: 'a', color })), color).toBe(MESSAGES.color)
    expect(error(await readBlockData('text', { html: 'a', background: '#FFF' }))).toBeNull()
  })
})

describe('image and social blocks', () => {
  it('needs an uploaded image; the click address is optional but must be http(s)', async () => {
    expect(error(await readBlockData('image', { title: 'A' }))).toBe(MESSAGES.imageRequired)
    expect(await readBlockData('image', { imageKey: 'm-0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f.png', title: 'Promo', url: '' }))
      .toEqual({ ok: true, value: { imageKey: 'm-0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f.png', title: 'Promo', url: '' } })
    expect(error(await readBlockData('image', { imageKey: 'm-0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f.png', url: 'contoh.id' }))).toBe(MESSAGES.url)
  })

  it('has no fields of its own (social)', async () => {
    expect(await readBlockData('social', { anything: 1 })).toEqual({ ok: true, value: {} })
  })

  it('refuses an unknown type', async () => {
    expect(error(await readBlockData('product' as 'social', {}))).toBe(MESSAGES.type)
  })
})

describe('show window', () => {
  it('may be open at either end, and must end after it starts', () => {
    expect(readWindow(null, '')).toEqual({ ok: true, value: { showFrom: null, showUntil: null } })
    expect(readWindow(1000, 2000)).toEqual({ ok: true, value: { showFrom: 1000, showUntil: 2000 } })
    expect(error(readWindow(2000, 2000))).toBe(MESSAGES.window)
    expect(error(readWindow('besok', null))).toBe(MESSAGES.window)
    expect(error(readWindow(1.5, null))).toBe(MESSAGES.window)
  })

  it('decides whether a block shows now (TC-01)', () => {
    const block = (visible: number, show_from: number | null, show_until: number | null) => ({ visible, show_from, show_until })
    expect(blockShows(block(1, null, null), 5)).toBe(true)
    expect(blockShows(block(0, null, null), 5)).toBe(false)
    expect(blockShows(block(1, 6, null), 5)).toBe(false)
    expect(blockShows(block(1, 5, 6), 5)).toBe(true)
    expect(blockShows(block(1, null, 5), 5)).toBe(false)
  })
})
