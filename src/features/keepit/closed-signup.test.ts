import { expect, it } from 'vitest'
import { env } from 'cloudflare:workers'
import { NO_PASSWORD, insertAccount } from '@/features/auth/server'
import { invalidatePublicSettings } from '@/features/settings/read'
import { database } from '@/server/db'
import { PASSWORD, accountSession, bootstrapAdmin, call, loginName } from '../../../tests/helpers'
import { appClient, failure, inDb } from './testing'

// `auth.publicSignup` in src/project/settings.overrides.ts: lists are shared by email, and signup proves no address.
const google = (name: string) => database(env).authGoogleLogin(name, loginName(name))
const phoneSignIn = (name: string, password: string) => appClient().apiKeys.exchange.mutate({ keyName: 'Phone', email: loginName(name), password })

it('lets no stranger in where signup had been opened, and keeps the accounts that are there', async () => {
  const { cookie } = await bootstrapAdmin()
  const member = await accountSession(cookie, 'anggota')
  await inDb(sql => {
    // A member who joined through Google while signup was open.
    const joined = insertAccount(sql, loginName('lama'), NO_PASSWORD, 'member', false)
    if ('error' in joined) throw new Error(joined.error)
    sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('lama', ?)", joined.user.id)
    sql.exec("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('auth.publicSignup', 'true', 'now')")
    invalidatePublicSettings(sql)
  })

  // On the web, and through Google.
  expect((await call('/api/auth/register', { method: 'POST', body: { username: loginName('orang_luar'), password: PASSWORD } })).status).toBe(409)
  expect(await google('baru')).toMatchObject({ code: 'registration_closed' })
  // From the Karakeep app: its "Sign up" opens this page in a browser; no procedure makes an account.
  const page = await call(`/signup?redirectUrl=${encodeURIComponent('karakeep://signin')}&skipSessionRedirect=1`)
  expect([page.status, page.headers.get('Location')]).toEqual([302, '/login'])
  expect((await appClient().config.clientConfig.query()).auth.disableSignups).toBe(true)
  const { users } = appClient() as unknown as { users: { create: { mutate: (input: unknown) => Promise<unknown> } } }
  expect(await failure(users.create.mutate({ name: 'Orang', email: loginName('orang_luar'), password: PASSWORD, confirmPassword: PASSWORD }))).toMatchObject({ code: 'NOT_FOUND' })
  expect(await inDb(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM users').one().n)).toBe(3)

  // The members who are there still get in: on the web, with the app, and through Google.
  expect((await call('/api/keepit/api-keys', { cookie: member })).status).toBe(200)
  expect((await phoneSignIn('anggota', 'Permanent-member-123!')).key).toMatch(/^kp_/)
  expect(await google('lama')).toHaveProperty('token')
  // An admin still adds people.
  expect((await call('/api/keepit/api-keys', { cookie: await accountSession(cookie, 'orang_baru') })).status).toBe(200)
})
