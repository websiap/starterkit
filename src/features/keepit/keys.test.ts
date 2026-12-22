import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import { accountSession, bootstrapAdmin, call, secretOf } from '../../../tests/helpers'
import { appClient, failure, keyOf } from './testing'

const UNAUTHORIZED = { code: 'UNAUTHORIZED', message: 'UNAUTHORIZED' }
const whoami = (key: string) => appClient(key).users.whoami.query()

/** An admin, and a member who finished signing in, with an API key. */
async function member() {
  const admin = await bootstrapAdmin()
  const cookie = await accountSession(admin.cookie, 'alice')
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: { id: number } }>()
  return { admin, cookie, id: user.id, key: await keyOf(user.id) }
}

describe('API keys', () => {
  it('stores no part of the secret', async () => {
    const { user } = await bootstrapAdmin()
    const { key, ...rest } = await database(env).keepitCreateApiKey(user.id, 'Phone')
    expect(key).toMatch(/^kp_[0-9A-Za-z]{22}_[0-9A-Za-z]{43}$/)
    expect(rest).toMatchObject({ name: 'Phone', scopes: ['fullaccess'] })
    const rows = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec('SELECT * FROM kp_api_keys').toArray())
    expect(rows).toHaveLength(1)
    expect(JSON.stringify(rows)).not.toContain(key.split('_')[2])
  })

  it('refuses a wrong secret, the secret of another key, and text that is no key', async () => {
    const { user } = await bootstrapAdmin()
    const [first, second] = [await keyOf(user.id), await keyOf(user.id)]
    const [, id] = first.split('_')
    for (const key of [`kp_${id}_${second.split('_')[2]}`, `kp_${id}_${'x'.repeat(43)}`, `${first}x`, 'nonsense']) {
      expect(await failure(whoami(key)), key).toEqual(UNAUTHORIZED)
    }
    expect((await whoami(first)).id).toBe(String(user.id))
  })

  it('does not take a browser session for a key', async () => {
    const { cookie } = await bootstrapAdmin()
    expect((await call('/api/trpc/users.whoami', { cookie })).status).toBe(401)
  })

  it('ends with its account: disabled, reset by an admin, deleted', async () => {
    const { admin, id, key } = await member()
    const change = (body: unknown) => call(`/api/admin/users/${id}`, { method: 'PUT', cookie: admin.cookie, body })
    expect((await whoami(key)).id).toBe(String(id))

    expect((await change({ active: false })).status).toBe(200)
    expect(await failure(whoami(key))).toEqual(UNAUTHORIZED)
    expect((await change({ active: true })).status).toBe(200)
    expect((await whoami(key)).id).toBe(String(id))

    expect((await change({ password: secretOf('member', 'Another-password-123!') })).status).toBe(200)
    expect(await failure(whoami(key))).toEqual(UNAUTHORIZED)

    expect((await call(`/api/admin/users/${id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(200)
    expect(await failure(whoami(key))).toEqual(UNAUTHORIZED)
    const left = await runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => state.storage.sql.exec<{ n: number }>('SELECT count(*) AS n FROM kp_api_keys').one().n)
    expect(left).toBe(0)
  })
})
