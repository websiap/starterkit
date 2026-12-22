import { env } from 'cloudflare:workers'
import { runInDurableObject } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { database } from '@/server/db'
import { PASSWORD, accountSession, addAccount, bootstrapAdmin, call, loginName, secretOf } from '../../../tests/helpers'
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

describe('apiKeys.exchange', () => {
  const signIn = (email: string, password: string, ip?: string) => appClient(undefined, [], ip).apiKeys.exchange.mutate({ keyName: 'Phone', email, password })

  it('gives a working key for the right email and password, however the email is typed', async () => {
    const { user } = await bootstrapAdmin()
    const created = await signIn(` ${loginName('owner').toUpperCase()} `, PASSWORD)
    expect(created).toMatchObject({ name: 'Phone', scopes: ['fullaccess'], createdAt: expect.any(Date) })
    expect((await whoami(created.key)).id).toBe(String(user.id))
  })

  it('answers a wrong password, an unknown account, and a disabled one alike', async () => {
    const { admin, id } = await member()
    expect((await call(`/api/admin/users/${id}`, { method: 'PUT', cookie: admin.cookie, body: { active: false } })).status).toBe(200)
    expect(await failure(signIn(loginName('owner'), 'Wrong-password-123!', '192.0.2.1'))).toEqual(UNAUTHORIZED)
    expect(await failure(signIn(loginName('nobody'), PASSWORD, '192.0.2.2'))).toEqual(UNAUTHORIZED)
    expect(await failure(signIn(loginName('alice'), 'Permanent-member-123!', '192.0.2.3'))).toEqual(UNAUTHORIZED)
    expect(await failure(signIn('not an email', PASSWORD, '192.0.2.4'))).toEqual(UNAUTHORIZED)
  })

  it('sends an account with a temporary password to the website first', async () => {
    const { cookie } = await bootstrapAdmin()
    await addAccount(cookie, 'alice')
    expect(await failure(signIn(loginName('alice'), secretOf('member')))).toMatchObject({ code: 'FORBIDDEN', message: expect.stringContaining('password') })
  })

  it('shares its attempt limit with the web login', async () => {
    await bootstrapAdmin()
    const ip = '192.0.2.10'
    for (let i = 0; i < 5; i++) expect(await failure(signIn(loginName('owner'), 'Wrong-password-123!', ip))).toEqual(UNAUTHORIZED)
    expect(await failure(signIn(loginName('owner'), PASSWORD, ip))).toMatchObject({ code: 'TOO_MANY_REQUESTS' })
    expect((await call('/api/auth/login', { method: 'POST', ip, body: { username: loginName('owner'), password: PASSWORD } })).status).toBe(429)
    expect((await signIn(loginName('owner'), PASSWORD, '192.0.2.11')).key).toMatch(/^kp_/)
  })
})

describe('apiKeys.validate', () => {
  it('accepts a working key, and limits wrong ones per caller', async () => {
    const { user } = await bootstrapAdmin()
    const key = await keyOf(user.id)
    const app = appClient(undefined, [], '192.0.2.20')
    expect(await app.apiKeys.validate.mutate({ apiKey: key })).toEqual({ success: true })
    for (let i = 0; i < 30; i++) expect(await failure(app.apiKeys.validate.mutate({ apiKey: 'wrong' }))).toEqual(UNAUTHORIZED)
    expect(await failure(app.apiKeys.validate.mutate({ apiKey: 'wrong' }))).toMatchObject({ code: 'TOO_MANY_REQUESTS' })
  })
})

describe('apiKeys.revoke', () => {
  it('ends the key that asks, and no other', async () => {
    const { user } = await bootstrapAdmin()
    const [mine, second] = [await database(env).keepitCreateApiKey(user.id, 'One'), await database(env).keepitCreateApiKey(user.id, 'Two')]
    expect(await failure(appClient(mine.key).apiKeys.revoke.mutate({ id: second.id }))).toMatchObject({ code: 'FORBIDDEN' })
    await appClient(mine.key).apiKeys.revoke.mutate({ id: mine.id })
    expect(await failure(whoami(mine.key))).toEqual(UNAUTHORIZED)
    expect((await whoami(second.key)).id).toBe(String(user.id))
  })
})

describe('/api/keepit/api-keys', () => {
  type Listed = { id: string; name: string; last_used_at: string | null }[]
  const list = async (cookie: string) => (await call('/api/keepit/api-keys', { cookie })).json<Listed>()

  it('makes, lists, and revokes the keys of the signed-in user', async () => {
    const { cookie } = await bootstrapAdmin()
    const response = await call('/api/keepit/api-keys', { method: 'POST', cookie, body: { name: ' Laptop ' } })
    expect(response.status).toBe(201)
    const { id, key } = await response.json<{ id: string; key: string }>()
    expect(await list(cookie)).toEqual([{ id, name: 'Laptop', created_at: expect.any(String), last_used_at: null }])
    await whoami(key)
    const used = (await list(cookie))[0]!.last_used_at
    expect(used).not.toBeNull()
    // Written once a day at most.
    await whoami(key)
    expect((await list(cookie))[0]!.last_used_at).toBe(used)
    expect((await call(`/api/keepit/api-keys/${id}`, { method: 'DELETE', cookie })).status).toBe(200)
    expect(await list(cookie)).toEqual([])
    expect(await failure(whoami(key))).toEqual(UNAUTHORIZED)
  })

  it('refuses a missing name, a visitor, and the key of somebody else', async () => {
    const { admin, cookie } = await member()
    expect((await call('/api/keepit/api-keys', { method: 'POST', cookie, body: { name: ' ' } })).status).toBe(400)
    expect((await call('/api/keepit/api-keys')).status).toBe(401)
    const [{ id }] = await list(cookie) as [Listed[0]]
    expect(await list(admin.cookie)).toEqual([])
    expect((await call(`/api/keepit/api-keys/${id}`, { method: 'DELETE', cookie: admin.cookie })).status).toBe(404)
    expect(await list(cookie)).toHaveLength(1)
  })
})
