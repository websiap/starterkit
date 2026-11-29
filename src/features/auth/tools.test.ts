import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { AuthUser } from '@/features/auth/contract'
import { database } from '@/server/db'
import { callTool, tools } from '@/server/tools'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

describe('auth.me', () => {
  it('returns the account projection the browser gets, nothing more, and takes no arguments', async () => {
    const admin = await bootstrapAdmin()
    const alice = await accountSession(admin.cookie, 'alice')
    const { user } = await (await call('/api/auth/me', { cookie: alice })).json<{ user: AuthUser }>()
    const me = (args: unknown) => callTool(tools, database(env), { user, grantId: 1, scopes: ['mcp:read'] }, 'auth.me', args)

    const outcome = await me({})
    expect(outcome).toEqual({ ok: true, data: user })
    expect(JSON.stringify(outcome)).not.toMatch(/hash|token/)
    expect(await me({ id: admin.user.id })).toMatchObject({ ok: false, code: 'invalid_input' })
  })
})
