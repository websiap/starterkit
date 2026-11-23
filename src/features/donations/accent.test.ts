import { describe, expect, it } from 'vitest'
import { DEFAULT_ACCENT, accentFor, accentHex, contrastOnWhite } from './accent'
import { bootstrapAdmin, call } from '../../../tests/helpers'

const put = (cookie: string, changes: unknown) => call('/api/admin/settings/donations-brand', { method: 'PUT', cookie, body: { changes } })
const shell = async () => (await (await call('/')).text()).match(/<div class="public-shell" style="([^"]*)"/)?.[1]

describe('accent colour', () => {
  it('reads a hex, the old preset names, and falls back to green on anything else', () => {
    expect(accentHex('#1E40AF')).toBe('#1e40af')
    expect(accentHex('blue')).toBe('#2563a8')
    expect(accentHex('')).toBe(DEFAULT_ACCENT)
    expect(accentHex('red;}body{display:none')).toBe(DEFAULT_ACCENT)
  })

  it('keeps white text on a dark accent and switches to dark text on a light one', () => {
    expect(accentFor('#296c4e')).toEqual({ accent: '#296c4e', ink: '#ffffff', text: '#296c4e' })
    const yellow = accentFor('#ffd400')
    expect(yellow.ink).toBe('#1a1f1c')
    expect(yellow.accent).toBe('#ffd400')
    expect(contrastOnWhite(yellow.text)).toBeGreaterThanOrEqual(4.5)
  })

  it('an admin saves a hex and the public pages use it; a malformed value is refused', async () => {
    const { cookie } = await bootstrapAdmin()
    expect(await shell()).toBe('--accent:#296c4e;--accent-ink:#ffffff;--accent-text:#296c4e')

    const bad = await put(cookie, { 'donations.themeColor': 'red;}' })
    expect(bad.status).toBe(422)
    expect(JSON.stringify(await bad.json())).toContain('#296c4e')

    expect((await put(cookie, { 'donations.themeColor': '#7c3aed' })).status).toBe(200)
    expect(await shell()).toBe('--accent:#7c3aed;--accent-ink:#ffffff;--accent-text:#7c3aed')
  })
})
