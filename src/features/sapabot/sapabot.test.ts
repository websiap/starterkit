import { describe, expect, it } from 'vitest'
import { env } from 'cloudflare:test'
import { database } from '@/server/db'
import { call } from '../../../tests/helpers'

describe('sapabot plugin skeleton', () => {
  it('renders the Indonesian public landing page at /', async () => {
    const res = await call('/')
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('SapaBot')
    expect(html).toContain('Masuk ke dasbor')
  })

  it('exposes sapabotStatus RPC on Db and ping on SapabotAgent', async () => {
    const status = await database(env).sapabotStatus()
    expect(status.ok).toBe(true)
    expect(status.ready).toBe(true)
    expect(status.aiConfigured).toBe(false)

    const agent = env.AGENT.get(env.AGENT.idFromName('telegram:test-user'))
    const pong = await agent.ping()
    expect(pong).toEqual({ ok: true })
  })
})
