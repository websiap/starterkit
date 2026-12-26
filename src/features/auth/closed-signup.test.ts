import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { invalidatePublicSettings } from '@/features/settings/read'
import { registry } from '@/features/settings/registry'
import { database } from '@/server/db'
import { PASSWORD, bootstrapAdmin, call, loginName, secretOf } from '../../../tests/helpers'

// `'auth.publicSignup': { hidden: true }` in a project's src/project/settings.overrides.ts, whatever this project sets.
const fixed = registry.fixed as Set<string>
const own = fixed.has('auth.publicSignup')
beforeEach(() => { fixed.add('auth.publicSignup') })
afterEach(() => { if (!own) fixed.delete('auth.publicSignup') })

const inMain = <T>(run: (sql: SqlStorage) => T) => runInDurableObject(database(env), (_, state) => run(state.storage.sql))
const register = (name: string) => call('/api/auth/register', { method: 'POST', body: { username: loginName(name), password: secretOf('member', PASSWORD) } })
const users = () => inMain(sql => sql.exec<{ n: number }>('SELECT count(*) AS n FROM users').one().n)

it('keeps signup closed where it was opened before the project hid the setting, or by a restored backup', async () => {
  await bootstrapAdmin()
  for (const mode of ['password', 'google-only']) {
    await inMain(sql => {
      sql.exec("INSERT OR REPLACE INTO settings (key, value, updated_at) VALUES ('auth.publicSignup', 'true', 'now'), ('auth.loginMode', ?, 'now')", JSON.stringify(mode))
      invalidatePublicSettings(sql)
    })
    expect((await register('orang')).status).toBe(mode === 'password' ? 409 : 403)
    expect(await database(env).authGoogleLogin('sub-baru', 'orang@gmail.com')).toMatchObject({ code: 'registration_closed' })
    expect((await call('/signup')).headers.get('location')).toBe('/login')
    expect(await (await call('/api/auth/settings')).json()).toMatchObject({ 'auth.publicSignup': false, 'auth.loginMode': mode })
  }
  expect(await users()).toBe(1)
})
