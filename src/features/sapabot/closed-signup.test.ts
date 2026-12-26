import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { NO_PASSWORD, insertAccount } from '@/features/auth/server'
import { invalidatePublicSettings } from '@/features/settings/read'
import { database } from '@/server/db'
import { PASSWORD, accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

// `auth.publicSignup` in src/project/settings.overrides.ts: every account reads all conversations and leads and writes to customers.
const inMain = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(database(env), (_, state) => run(state.storage.sql))
const google = (sub: string) => database(env).authGoogleLogin(sub, `${sub}@example.test`)

it('lets no stranger in where signup had been opened, and keeps the accounts that are there', async () => {
  const { cookie } = await bootstrapAdmin()
  const member = await accountSession(cookie, 'anggota')
  await inMain(sql => {
    // A member who joined through Google while signup was open.
    const joined = insertAccount(sql, 'lama', NO_PASSWORD, 'member', false)
    if ('error' in joined) throw new Error(joined.error)
    sql.exec("INSERT INTO auth_google_identities (sub, user_id) VALUES ('lama', ?)", joined.user.id)
    sql.exec("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('auth.publicSignup', 'true', 'now')")
    invalidatePublicSettings(sql)
  })

  expect((await call('/api/auth/register', { method: 'POST', body: { username: 'orang_luar', password: PASSWORD } })).status).toBe(409)
  expect(await google('baru')).toMatchObject({ code: 'registration_closed' })
  expect(await inMain(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM users').one().n)).toBe(3)

  expect(await google('lama')).toHaveProperty('token')
  expect((await call('/api/sapabot/inbox', { cookie: member })).status).toBe(200)
  // An admin still adds people.
  expect((await call('/api/sapabot/inbox', { cookie: await accountSession(cookie, 'orang_baru') })).status).toBe(200)
})
