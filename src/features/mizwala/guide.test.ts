import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { TV_SHELL_MARKER } from '../../project/head'

describe('administrator guide', () => {
  it('serves /panduan to anyone, with this host\'s TV address and its own stylesheet', async () => {
    const response = await call('/panduan', { headers: { Accept: 'text/html' } })
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain('Menyiapkan layar masjid')
    expect(html).toMatch(/<code>https?:\/\/[^<]+\/tv<\/code>/)
    expect(html).toContain('File gambar, video, dan audio tidak ikut')
    expect(html).toContain('/src/project/guide.css')
    expect(html).not.toContain(TV_SHELL_MARKER) // the TV worker must never keep this page
  })
})
