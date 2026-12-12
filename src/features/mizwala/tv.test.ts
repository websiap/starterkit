import { describe, expect, it } from 'vitest'
import { TV_SHELL_MARKER } from '@/project/head'
import { call } from '../../../tests/helpers'

describe('/tv page', () => {
  it('serves the TV client with the service-worker marker, without the starter stylesheet', async () => {
    const response = await call('/tv', { headers: { Accept: 'text/html' } })
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain(TV_SHELL_MARKER)
    expect(html).toContain('/src/features/mizwala/tv/entry.tsx')
    expect(html).not.toContain('/src/ui/style.css')
  })

  it('puts the marker on no other page', async () => {
    expect(await (await call('/login', { headers: { Accept: 'text/html' } })).text()).not.toContain(TV_SHELL_MARKER)
  })
})

describe('GET /api/tv/time', () => {
  it('answers the server clock to anyone, never cached', async () => {
    const before = Date.now()
    const response = await call('/api/tv/time')
    expect(response.status).toBe(200)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const { now } = await response.json() as { now: number }
    expect(now).toBeGreaterThanOrEqual(before)
    expect(now).toBeLessThanOrEqual(Date.now())
  })
})
