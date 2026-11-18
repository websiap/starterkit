import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call } from '../../../tests/helpers'

// The plugin's pages exist and keep the starter's access rules. Feature tests come with each phase.
const html = (path: string, cookie = '') => call(path, { cookie, headers: { 'Content-Type': 'text/html' } })

describe('event plugin pages', () => {
  it('serves the organizer page at / to anyone', async () => {
    const response = await html('/')
    expect(response.status).toBe(200)
    expect(await response.text()).toContain('Belum ada acara yang dibuka')
  })

  it('serves /app and /app/acara to a signed-in account and sends others to login', async () => {
    expect((await html('/app')).status).toBe(302)
    const { cookie } = await bootstrapAdmin()
    for (const path of ['/app', '/app/acara', '/admin']) expect((await html(path, cookie)).status).toBe(200)
  })
})
