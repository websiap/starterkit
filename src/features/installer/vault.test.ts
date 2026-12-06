import { beforeEach, describe, expect, it } from 'vitest'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Vault } from './contract'

// The token vault's server side: a member's own ciphertext, stored as is, written only over the version it replaces.

const SALT = 'AAAAAAAAAAAAAAAAAAAAAA=='
const vaultInput = (version: number, data = 'v1:aXY=:Y2lwaGVy') => ({ salt: SALT, iterations: 600_000, data, version })
const get = async (cookie: string) => (await (await call('/api/installer/vault', { cookie })).json<{ vault: Vault | null }>()).vault
const put = (cookie: string, body: unknown) => call('/api/installer/vault', { method: 'PUT', cookie, body })

let admin = ''
beforeEach(async () => { admin = (await bootstrapAdmin()).cookie })

describe('token vault', () => {
  it('needs a session', async () => {
    expect((await call('/api/installer/vault')).status).toBe(401)
    expect((await put('', vaultInput(0))).status).toBe(401)
  })

  it('stores a new vault, then replaces it only over the version it read', async () => {
    const alice = await accountSession(admin, 'alice')
    expect(await get(alice)).toBeNull()
    const created = await put(alice, vaultInput(0))
    expect(created.status).toBe(200)
    expect((await created.json<{ vault: Vault }>()).vault).toEqual({ ...vaultInput(0), version: 1 })

    const stale = await put(alice, vaultInput(0, 'v1:aXY=:b3RoZXI='))
    expect(stale.status).toBe(409)
    expect((await stale.json<{ vault: Vault }>()).vault.data).toBe('v1:aXY=:Y2lwaGVy')

    expect((await put(alice, vaultInput(1, 'v1:aXY=:bmV3'))).status).toBe(200)
    expect(await get(alice)).toEqual({ ...vaultInput(1, 'v1:aXY=:bmV3'), version: 2 })
  })

  it('keeps each member to their own vault', async () => {
    const alice = await accountSession(admin, 'alice')
    const bob = await accountSession(admin, 'bob')
    await put(alice, vaultInput(0))
    expect(await get(bob)).toBeNull()
    // Bob writing version 0 makes his own vault; Alice's stays.
    expect((await put(bob, vaultInput(0, 'v1:aXY=:Ym9i'))).status).toBe(200)
    expect((await get(alice))!.data).toBe('v1:aXY=:Y2lwaGVy')
    expect((await call('/api/installer/vault', { method: 'DELETE', cookie: bob })).status).toBe(204)
    expect(await get(bob)).toBeNull()
    expect(await get(alice)).not.toBeNull()
  })

  it('refuses what is not a sealed vault', async () => {
    const alice = await accountSession(admin, 'alice')
    for (const body of [
      { ...vaultInput(0), data: 'plain token' },
      { ...vaultInput(0), data: `v1:aXY=:${'A'.repeat(70_000)}` },
      { ...vaultInput(0), salt: 'short' },
      { ...vaultInput(0), iterations: 1000 },
      { ...vaultInput(0), version: -1 },
      null,
    ]) expect((await put(alice, body)).status).toBe(400)
    expect(await get(alice)).toBeNull()
  })
})
