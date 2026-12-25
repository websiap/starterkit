import { describe, expect, it } from 'vitest'
import { makeVaultKeys, openUserKey, unlockWith } from './app/crypto'
import { enc, HASH, owner, query, refresh, token, two, WRONG, type Vault } from './testing'

// Changing the master password on the web. First what must leave the old one working: a mistake here locks a person out for good.

const NEXT = btoa('the-new-master-password-hash-32b')
const change = (extra: Record<string, unknown> = {}) => ({ currentPasswordHash: HASH, newPasswordHash: NEXT, kdfIterations: 600_000, key: enc('new-key'), ...extra })
const row = async () => (await query('SELECT password_hash, key, kdf, kdf_iterations, private_key, security_stamp, revision_date FROM vaultkit_accounts ORDER BY rowid'))
const opens = async (vault: Vault, hash: string) => (await vault.web('/unlock', 'POST', { masterPasswordHash: hash })).status === 200

describe('a refused change of the master password leaves the old one working', () => {
  it('for a wrong current password, and after five of them also the right one waits', async () => {
    const vault = await owner()
    const before = await row()
    for (let i = 0; i < 5; i++) {
      const response = await vault.web('/password', 'POST', change({ currentPasswordHash: WRONG }))
      expect(response.status).toBe(400)
      expect(await response.json()).toEqual({ error: 'Master password sekarang salah.' })
    }
    expect((await vault.web('/password', 'POST', change())).status).toBe(429)
    expect((await vault.web('/unlock', 'POST', { masterPasswordHash: HASH })).status).toBe(429) // one counter for both
    expect(await row()).toEqual(before)
  })

  it.each([
    ['no new hash', { newPasswordHash: undefined }], ['a short hash', { newPasswordHash: 'x' }], ['a hash that is not text', { newPasswordHash: 5 }],
    ['no key', { key: undefined }], ['a key in the clear', { key: 'kunci' }], ['a key without a MAC', { key: `2.${btoa('iv')}|${btoa('ct')}` }], ['another key type', { key: enc(1).replace('2.', '0.') }],
    ['too few iterations', { kdfIterations: 5000 }], ['too many iterations', { kdfIterations: 900_000_000 }], ['no iterations', { kdfIterations: undefined }], ['Argon2id', { kdf: 1, kdfIterations: 3, kdfMemory: 64, kdfParallelism: 4 }],
    ['the same password', { newPasswordHash: HASH }],
  ])('for a body with %s', async (_, wrong) => {
    const vault = await owner()
    const before = await row()
    expect((await vault.web('/password', 'POST', change(wrong))).status).toBe(400)
    expect(await row()).toEqual(before)
    expect(await opens(vault, HASH)).toBe(true)
  })

  it('for a page that opened the vault before another change, and without a session', async () => {
    const vault = await owner()
    const before = await row()
    for (const stamp of ['', 'old']) {
      const response = await vault.web('/password', 'POST', change(), stamp)
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ relock: true })
    }
    expect((await vault.web('/password', 'POST', change(), undefined)).status).toBe(200)
    expect(await row()).not.toEqual(before)
  })

  it('when two changes run at the same time only one counts, whole', async () => {
    const vault = await owner()
    const { stamp } = await vault.contents()
    const hashes = [1, 2, 3].map(n => btoa(`concurrent-master-password-hash${n}`))
    const answers = await Promise.all(hashes.map((newPasswordHash, i) => vault.web('/password', 'POST', change({ newPasswordHash, key: enc(`key-${i}`) }), stamp)))
    expect(answers.map(answer => answer.status).sort()).toEqual([200, 409, 409])
    const won = answers.findIndex(answer => answer.status === 200)
    expect(await row()).toMatchObject([{ key: enc(`key-${won}`) }])
    expect(await opens(vault, HASH)).toBe(false)
    for (const [i, hash] of hashes.entries()) expect(await opens(vault, hash)).toBe(i === won)
  })

  it('when the vault is disabled', async () => {
    const vault = await owner()
    const { stamp } = await vault.contents()
    await query('UPDATE vaultkit_accounts SET disabled_at = ?', new Date().toISOString())
    const before = await row()
    expect((await vault.web('/password', 'POST', change(), stamp)).status).toBe(403)
    expect(await row()).toEqual(before)
  })
})

describe('a changed master password', () => {
  it('opens the vault, ends the old password and every app, and touches no item or other vault', async () => {
    const { mine, other } = await two()
    await mine.web('/ciphers', 'POST', { type: 1, name: enc(5) })
    const before = await mine.contents()
    const [ownBefore, otherBefore] = await row()
    const { refresh_token } = await mine.signIn()
    const answer = await mine.web('/password', 'POST', change({ kdfIterations: 700_000 }))
    expect(answer.status).toBe(200)
    const { stamp } = await answer.json<{ stamp: string }>()
    const [own, theirs] = await row()
    expect(theirs).toEqual(otherBefore)
    expect(own).toMatchObject({ key: enc('new-key'), kdf: 0, kdf_iterations: 700_000, private_key: ownBefore!.private_key, security_stamp: stamp })
    expect(stamp).not.toBe(before.stamp)
    expect(JSON.stringify(own)).not.toContain(NEXT) // hashed again
    expect((await mine.contents()).ciphers).toEqual(before.ciphers)
    expect((await mine.api('/sync')).status).toBe(401)
    expect((await refresh(refresh_token)).status).toBe(400)
    expect((await token(mine.email)).status).toBe(400)
    const again = await token(mine.email, NEXT)
    expect(again.status).toBe(200)
    expect(await again.json()).toMatchObject({ Key: enc('new-key'), KdfIterations: 700_000 })
    expect(await opens(mine, HASH)).toBe(false)
    expect(await opens(mine, NEXT)).toBe(true)
    expect((await other.api('/sync')).status).toBe(200)
    // A tab that opened the vault earlier cannot save any more; this one goes on with the new stamp.
    expect((await mine.web('/ciphers', 'POST', { type: 1, name: enc(6) }, before.stamp)).status).toBe(409)
    expect((await mine.web('/ciphers', 'POST', { type: 1, name: enc(6) }, stamp)).status).toBe(200)
  })

  it('gives no refresh token to a login that was checked with the old password', async () => {
    const vault = await owner()
    const { env } = await import('cloudflare:workers')
    const { database } = await import('@/server/db')
    const [account] = await query<{ id: string; security_stamp: string }>('SELECT id, security_stamp FROM vaultkit_accounts')
    expect((await vault.web('/password', 'POST', change())).status).toBe(200)
    expect(await database(env).vaultkitSaveRefreshToken('a'.repeat(64), account!.id, Date.now() + 1e6, account!.security_stamp)).toBe(false)
    expect(await query('SELECT 1 AS x FROM vaultkit_refresh_tokens')).toEqual([])
  })
})

describe('the new wrapping made in the browser', () => {
  it('holds the same user key, opens with the new password only, and starts from the right current one', async () => {
    const [old, next, email] = ['kopi pagi di teras belakang', 'teh sore di halaman depan', 'sari@example.test']
    const made = await makeVaultKeys(old, email, 100_000)
    const unlocking = await unlockWith(old, email, 100_000)
    const { hash, key } = await unlocking.rewrap(made.key, next, 110_000)
    expect(await openUserKey(key, next, email, 110_000)).toEqual(await openUserKey(made.key, old, email, 100_000))
    expect(hash).toBe((await unlockWith(next, email, 110_000)).hash)
    await expect(openUserKey(key, old, email, 110_000)).rejects.toThrow()
    await expect((await unlockWith('salah salah salah', email, 100_000)).rewrap(made.key, next, 110_000)).rejects.toThrow()
  })
})
