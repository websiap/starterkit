import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { authStatus, register } from './server'
import { PASSWORD, call, loginName } from '../../../tests/helpers'

// The test Worker has no SETUP_CODE (it is not in .dev.vars.example), so the code path runs inside the object
// with an explicit expected code.
const main = () => env.DB.get(env.DB.idFromName('main'))
const CODE = 'a'.repeat(64)
const registerWith = (name: string, given: unknown, expected: string | undefined = CODE, clientKey = 'client-1') =>
  runInDurableObject(main(), (_instance, state) =>
    register(state.storage, env.AUTH_PEPPER, loginName(name), PASSWORD, clientKey, { expected, given }))

describe('SETUP_CODE', () => {
  it('is not asked for without the secret: /api/auth/me has no setupCode and setup works as before', async () => {
    const me = await (await call('/api/auth/me')).json<Record<string, unknown>>()
    expect(me.setup).toBe(true)
    expect(me).not.toHaveProperty('setupCode')
    const response = await call('/api/auth/register', { method: 'POST', body: { username: loginName('owner'), password: PASSWORD } })
    expect(response.status).toBe(200)
  })

  it('is reported during setup only', async () => {
    const before = await runInDurableObject(main(), (_instance, state) => authStatus(state.storage, null, true))
    expect(before).toEqual({ setup: true, user: null, setupCode: true })
    expect('user' in await registerWith('owner', CODE)).toBe(true)
    const after = await runInDurableObject(main(), (_instance, state) => authStatus(state.storage, null, true))
    expect(after).toEqual({ setup: false, user: null })
  })

  it('refuses the first admin without the right code, and counts it as an attempt', async () => {
    expect(await registerWith('owner', undefined)).toEqual({ error: 'Kode setup salah.', status: 403 })
    expect(await registerWith('owner', 'b'.repeat(64))).toEqual({ error: 'Kode setup salah.', status: 403 })
    expect(await registerWith('owner', CODE.slice(1))).toEqual({ error: 'Kode setup salah.', status: 403 })
    for (let i = 0; i < 2; i++) await registerWith('owner', 'wrong')
    expect(await registerWith('owner', CODE)).toEqual({ error: 'Terlalu banyak percobaan. Coba lagi nanti.', status: 429 })
    const created = await registerWith('owner2', CODE, CODE, 'client-2')
    expect('user' in created && created.user.role).toBe('admin')
  })

  it('does not apply once an admin exists', async () => {
    expect('user' in await registerWith('owner', CODE)).toBe(true)
    // Later sign-ups are governed by auth.publicSignup (off by default), not by the code.
    expect(await registerWith('member', CODE, CODE, 'client-2')).toMatchObject({ code: 'registration_closed', status: 409 })
  })
})
