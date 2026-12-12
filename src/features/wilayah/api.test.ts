// The public API's edges that need no data: a path under /api/v1 without a file reaches the Worker, which answers
// as the plugin's serverApi (no session, CORS for any origin). Static files themselves are served before the Worker
// runs; their headers come from public/_headers and were checked on `vite preview` (docs/wilayah/PLAN.md, Log).
import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'

describe('wilayah public API edges', () => {
  it('answers a missing file with a 404 JSON that any origin may read', async () => {
    const response = await call('/api/v1/villages/99.99.99.json', { headers: { Origin: 'https://toko.example' } })
    expect(response.status).toBe(404)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
    expect(await response.json()).toEqual({ error: 'Tidak ditemukan.' })
  })

  it('answers a CORS preflight without a session', async () => {
    const response = await call('/api/v1/search', {
      method: 'OPTIONS', headers: { Origin: 'https://toko.example', 'Access-Control-Request-Method': 'GET' },
    })
    expect(response.status).toBe(204)
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*')
  })
})
