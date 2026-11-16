import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, ORIGIN } from '../../../tests/helpers'

const socket = (cookie: string, origin = ORIGIN) => call('/api/events', { cookie, headers: { Upgrade: 'websocket', Origin: origin } })

describe('shared book realtime boundary', () => {
  it('rejects anonymous and cross-origin connections', async () => {
    expect((await socket('')).status).toBe(401)
    const { cookie } = await bootstrapAdmin()
    expect((await socket(cookie, 'https://untrusted.example')).status).toBe(403)
  })

  it('invalidates a connected member after shared writes without exposing expense data', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await socket(cookie)
    expect(response.status).toBe(101)
    const ws = response.webSocket!
    ws.accept()
    const message = Promise.withResolvers<string>()
    ws.addEventListener('message', (event) => message.resolve(String(event.data)), { once: true })
    const created = await call('/api/categories', { method: 'POST', cookie, body: { name: 'Rumah', color: '#112233' } })
    expect(created.status).toBe(201)
    expect(await message.promise).toBe('changed')
    ws.close()
  })

  it('closes an established connection when its session logs out', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await socket(cookie)
    const ws = response.webSocket!
    ws.accept()
    const closed = Promise.withResolvers<number>()
    ws.addEventListener('close', (event) => closed.resolve(event.code), { once: true })
    expect((await call('/api/auth/logout', { method: 'POST', cookie })).status).toBe(200)
    expect(await closed.promise).toBe(4001)
  })
})
