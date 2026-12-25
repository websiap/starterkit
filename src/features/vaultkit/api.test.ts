import { describe, expect, it } from 'vitest'
import { call } from '../../../tests/helpers'
import { TRASH_MS } from './contract'
import { enc, HASH, owner, PUBLIC_KEY, query, refresh, token, two, WRONG, type Cipher, type Vault } from './testing'

// The Bitwarden API of stage 2, in the shapes the clients send. The server never decrypts, so shaped EncStrings do.

const NEXT = btoa('the-new-master-password-hash-32b')
const HEX = 'ab'.repeat(16)
const make = async (vault: Vault, n: number, extra: Record<string, unknown> = {}) => (await vault.api('/ciphers', 'POST', { type: 1, name: enc(n), login: { username: enc(n) }, ...extra })).json<Cipher>()
const folder = async (vault: Vault, n: number) => (await vault.api('/folders', 'POST', { name: enc(n) })).json<{ id: string }>()
const accountRow = async () => (await query('SELECT password_hash, key, kdf, kdf_iterations, private_key, public_key, security_stamp, user_key_id FROM vaultkit_accounts ORDER BY rowid'))[0]!
const states = async (vault: Vault) => Object.fromEntries((await vault.contents()).ciphers.map(cipher => [cipher.id, cipher.deletedDate ? 'trash' : cipher.folderId ?? 'none']))

describe('every route of the Bitwarden API', () => {
  it('asks for a token, except the public ones', async () => {
    const PUBLIC = ['/config', '/api/config', '/identity/accounts/prelogin', '/identity/accounts/prelogin/password', '/identity/accounts/register', '/api/accounts/register', '/identity/connect/token', '/api/devices/knowndevice', '/api/accounts/password-hint']
    const files = import.meta.glob<Record<string, unknown>>('./routes/api/bw/**/*.ts', { eager: true })
    const seen: string[] = []
    for (const [file, routes] of Object.entries(files)) {
      const path = file.slice('./routes/api/bw'.length, -'.ts'.length).replace(/\/index$/, '')
      if (PUBLIC.includes(path)) { seen.push(path); continue }
      for (const method of Object.keys(routes).filter(name => name === name.toUpperCase())) {
        const response = await call(`/api/bw${path.replace('[id]', crypto.randomUUID())}`, { method, body: method === 'GET' ? undefined : {}, headers: { Origin: 'chrome-extension://bitwarden' } })
        expect(response.status, `${method} ${path}`).toBe(401)
      }
    }
    expect(seen.sort()).toEqual([...PUBLIC].sort())
  })
})

describe('items: list, partial, and many at once', () => {
  it('lists, moves, trashes, restores, and deletes only the account\'s own', async () => {
    const { mine, other } = await two()
    const [a, b, c] = [await make(mine, 1), await make(mine, 2), await make(mine, 3)]
    const foreign = await make(other, 4)
    const home = await folder(mine, 1)
    const theirs = await folder(other, 2)
    const ids = [a.id, b.id, foreign.id, 'missing']
    expect(await (await mine.api('/ciphers')).json()).toMatchObject({ object: 'list', continuationToken: null, data: [{ id: a.id }, { id: b.id }, { id: c.id }] })
    for (const method of ['PUT', 'POST']) expect((await mine.api('/ciphers/move', method, { ids, folderId: home.id })).status).toBe(200)
    expect(await states(mine)).toEqual({ [a.id]: home.id, [b.id]: home.id, [c.id]: 'none' })
    expect((await mine.api('/ciphers/move', 'PUT', { ids, folderId: theirs.id })).status).toBe(404)
    expect((await mine.api('/ciphers/move', 'PUT', { ids: [b.id], folderId: null })).status).toBe(200)
    expect((await mine.api('/ciphers/delete', 'PUT', { ids })).status).toBe(200)
    expect(await states(mine)).toEqual({ [a.id]: 'trash', [b.id]: 'trash', [c.id]: 'none' })
    const restored = await (await mine.api('/ciphers/restore', 'PUT', { ids: [a.id, foreign.id] })).json<{ data: Cipher[] }>()
    expect(restored).toMatchObject({ object: 'list', data: [{ id: a.id, deletedDate: null, folderId: home.id }] })
    expect((await mine.api('/ciphers/delete', 'POST', { ids: [a.id, foreign.id] })).status).toBe(200)
    expect((await mine.api('/ciphers', 'DELETE', { ids: [b.id, foreign.id] })).status).toBe(200)
    expect(await states(mine)).toEqual({ [c.id]: 'none' })
    expect(await states(other)).toEqual({ [foreign.id]: 'none' })
    for (const body of [{}, { ids: 'x' }, { ids: [1] }]) expect((await mine.api('/ciphers/delete', 'PUT', body)).status).toBe(400)
  })

  it('moves the revision date, so other clients sync', async () => {
    const vault = await owner()
    const item = await make(vault, 1)
    const before = Number(await (await vault.api('/accounts/revision-date')).text())
    await vault.api('/ciphers/delete', 'PUT', { ids: [item.id] })
    expect(Number(await (await vault.api('/accounts/revision-date')).text())).toBeGreaterThan(before)
    expect((await vault.contents()).ciphers[0]!.revisionDate > item.revisionDate).toBe(true)
  })

  it('changes only the folder and the favourite of an item with partial', async () => {
    const { mine, other } = await two()
    const item = await make(mine, 1, { futureField: { a: 1 } })
    const home = await folder(mine, 1)
    const theirs = await folder(other, 2)
    expect(await (await mine.api(`/ciphers/${item.id}/partial`, 'PUT', { folderId: home.id, favorite: true })).json()).toMatchObject({ id: item.id, folderId: home.id, favorite: true, name: enc(1), futureField: { a: 1 } })
    expect(await (await mine.api(`/ciphers/${item.id}/partial`, 'POST', { favorite: false })).json()).toMatchObject({ folderId: home.id, favorite: false })
    expect(await (await mine.api(`/ciphers/${item.id}/partial`, 'PUT', { folderId: theirs.id })).json()).toMatchObject({ folderId: null })
    expect((await other.api(`/ciphers/${item.id}/partial`, 'PUT', { favorite: true })).status).toBe(404)
    expect((await mine.api(`/ciphers/${item.id}/partial`, 'PUT', { favorite: 'ya' })).status).toBe(400)
  })

  it('purges the whole vault only with the master password', async () => {
    const { mine, other } = await two()
    await make(mine, 1); await folder(mine, 1); await make(other, 2)
    expect((await mine.api('/ciphers/purge', 'POST', { masterPasswordHash: WRONG })).status).toBe(400)
    expect((await mine.api('/ciphers/purge?organizationId=x', 'POST', { masterPasswordHash: HASH })).status).toBe(400)
    expect((await mine.contents()).ciphers).toHaveLength(1)
    expect((await mine.api('/ciphers/purge', 'POST', { masterPasswordHash: HASH })).status).toBe(200)
    expect(await mine.contents()).toMatchObject({ ciphers: [], folders: [] })
    expect((await other.contents()).ciphers).toHaveLength(1)
    expect((await mine.api('/sync')).status).toBe(200) // still signed in
  })
})

describe('trash', () => {
  it('keeps an item 30 days less a moment and deletes it at 30 days, only in that account', async () => {
    const { deleteOldTrash } = await import('./server')
    const { runInDurableObject } = await import('cloudflare:test')
    const { env } = await import('cloudflare:workers')
    const { database } = await import('@/server/db')
    const { mine, other } = await two()
    const [a, kept] = [await make(mine, 1), await make(mine, 2)]
    const foreign = await make(other, 3)
    const at = '2026-01-01T00:00:00.000Z'
    await query('UPDATE vaultkit_ciphers SET deleted_at = ? WHERE id IN (?, ?)', at, a.id, foreign.id)
    const [account] = await query<{ id: string }>('SELECT account_id AS id FROM vaultkit_ciphers WHERE id = ?', a.id)
    const clean = (now: number) => runInDurableObject(database(env), (_db, { storage }) => deleteOldTrash(storage.sql, account!.id, now))
    expect(await clean(Date.parse(at) + TRASH_MS - 1)).toBe(0)
    expect(await clean(Date.parse(at) + TRASH_MS)).toBe(1)
    expect(await query('SELECT id FROM vaultkit_ciphers ORDER BY rowid')).toEqual([{ id: kept.id }, { id: foreign.id }])
  })

  it('cleans with a login, a web unlock, and a write, and tells the clients; a new visit to the trash starts over', async () => {
    const vault = await owner()
    const old = new Date(Date.now() - TRASH_MS - 1000).toISOString()
    const recent = new Date(Date.now() - TRASH_MS + 3_600_000).toISOString()
    for (const clean of [() => vault.again(), () => vault.web('/unlock', 'POST', { masterPasswordHash: HASH }), () => folder(vault, 9)]) {
      const [gone, stays] = [await make(vault, 1), await make(vault, 2)]
      await query('UPDATE vaultkit_ciphers SET deleted_at = CASE id WHEN ? THEN ? ELSE ? END', gone.id, old, recent)
      const [before] = await query<{ at: string }>('SELECT revision_date AS at FROM vaultkit_accounts')
      await clean()
      expect(await query('SELECT id FROM vaultkit_ciphers')).toEqual([{ id: stays.id }])
      expect((await query<{ at: string }>('SELECT revision_date AS at FROM vaultkit_accounts'))[0]!.at >= before!.at).toBe(true)
      await vault.api(`/ciphers/${stays.id}/delete`, 'PUT') // in the trash already: its date stays
      expect((await vault.contents()).ciphers[0]!.deletedDate).toBe(recent)
      await vault.api(`/ciphers/${stays.id}/restore`, 'PUT')
      await vault.api(`/ciphers/${stays.id}/delete`, 'PUT')
      expect((await vault.contents()).ciphers[0]!.deletedDate! > recent).toBe(true)
      await vault.api(`/ciphers/${stays.id}`, 'DELETE')
    }
  })
})

describe('account', () => {
  it('changes the name, gives the keys, never takes other keys, and verifies the master password', async () => {
    const vault = await owner()
    expect(await (await vault.api('/accounts/profile', 'PUT', { name: 'Sari', masterPasswordHint: 'kopi' })).json()).toMatchObject({ name: 'Sari', object: 'profile', masterPasswordHint: null })
    expect(await (await vault.api('/accounts/profile')).json()).toMatchObject({ name: 'Sari' })
    expect((await vault.api('/accounts/profile', 'PUT', { name: 'x'.repeat(101) })).status).toBe(400)
    expect(await (await vault.api('/accounts/keys')).json()).toMatchObject({ object: 'keys', key: enc(1), publicKey: PUBLIC_KEY, privateKey: enc(2) })
    expect((await vault.api('/accounts/keys', 'POST', { publicKey: 'y'.repeat(200), encryptedPrivateKey: enc(9) })).status).toBe(400)
    expect(await accountRow()).toMatchObject({ public_key: PUBLIC_KEY, private_key: enc(2) })
    expect((await vault.api('/accounts/verify-password', 'POST', { masterPasswordHash: HASH })).status).toBe(200)
    for (let i = 0; i < 5; i++) expect((await vault.api('/accounts/verify-password', 'POST', { masterPasswordHash: WRONG })).status).toBe(400)
    const limited = await vault.api('/accounts/verify-password', 'POST', { masterPasswordHash: HASH })
    expect(limited.status).toBe(429)
    expect(await limited.json()).toMatchObject({ object: 'error', message: expect.any(String) })
    expect((await call('/api/accounts/password-hint', { method: 'POST', body: { email: vault.email }, headers: { Origin: 'x://y' } })).status).toBe(400)
  })

  const KDF = { kdfType: 0, iterations: 600_000, memory: null, parallelism: null }
  const secret = (kdf: Record<string, unknown> = KDF, salt = 'owner@example.test') => ({
    masterPasswordHash: HASH, authenticationData: { kdf, masterPasswordAuthenticationHash: NEXT, salt }, unlockData: { kdf, masterKeyWrappedUserKey: enc('next'), salt },
  })
  const legacy = { masterPasswordHash: HASH, newMasterPasswordHash: NEXT, key: enc('next') }

  it.each([['the new shape', secret()], ['the old shape', legacy]])('changes the master password with %s, and signs every client out', async (_, body) => {
    const vault = await owner()
    const { refresh_token } = await vault.signIn()
    const before = await accountRow()
    expect((await vault.api('/accounts/password', 'POST', { ...body, masterPasswordHash: WRONG })).status).toBe(400)
    expect(await accountRow()).toEqual(before)
    expect((await vault.api('/accounts/password', 'POST', body)).status).toBe(200)
    expect(await accountRow()).toMatchObject({ key: enc('next'), kdf: 0, kdf_iterations: 600_000, private_key: enc(2) })
    expect((await vault.api('/sync')).status).toBe(401)
    expect((await refresh(refresh_token)).status).toBe(400)
    expect((await token(vault.email)).status).toBe(400)
    expect(await (await token(vault.email, NEXT)).json()).toMatchObject({ Key: enc('next') })
  })

  it('refuses a password change that would not open again', async () => {
    const vault = await owner()
    const before = await accountRow()
    const other = secret()
    for (const body of [secret({ ...KDF, iterations: 700_000 }), secret(KDF, 'lain@example.test'), { ...legacy, key: 'kunci' }, { ...legacy, key: undefined }, { ...legacy, newMasterPasswordHash: '' }, { ...legacy, newMasterPasswordHash: HASH },
      { ...other, unlockData: { ...other.unlockData, kdf: { ...KDF, iterations: 700_000 } } }, { ...other, unlockData: null }, {}]) {
      expect((await vault.api('/accounts/password', 'POST', body)).status, JSON.stringify(body)).toBe(400)
    }
    expect(await accountRow()).toEqual(before)
    await vault.again()
  })

  it('changes PBKDF2 iterations, and refuses Argon2id', async () => {
    const vault = await owner()
    const before = await accountRow()
    const argon = { kdfType: 1, iterations: 3, memory: 64, parallelism: 4 }
    const more = { ...KDF, iterations: 800_000 }
    for (const body of [secret(argon), { ...legacy, kdf: 1, kdfIterations: 3, kdfMemory: 64, kdfParallelism: 4 }, secret({ ...KDF, iterations: 5000 }), { ...secret(more), authenticationData: secret().authenticationData }, legacy]) {
      expect((await vault.api('/accounts/kdf', 'POST', body)).status, JSON.stringify(body)).toBe(400)
    }
    expect(await accountRow()).toEqual(before)
    expect((await vault.api('/accounts/kdf', 'POST', secret(more))).status).toBe(200)
    expect(await accountRow()).toMatchObject({ kdf: 0, kdf_iterations: 800_000 })
    await vault.again(NEXT)
    expect((await vault.api('/accounts/kdf', 'POST', { masterPasswordHash: NEXT, newMasterPasswordHash: HASH, key: enc('back'), kdf: 0, kdfIterations: 650_000 })).status).toBe(200)
    expect(await (await call('/identity/accounts/prelogin', { method: 'POST', body: { email: vault.email }, headers: { Origin: 'x://y' } })).json()).toMatchObject({ kdf: 0, kdfIterations: 650_000 })
  })

  it('ends every session with a new stamp, and keeps the password', async () => {
    const vault = await owner()
    const { stamp } = await vault.contents()
    const { refresh_token } = await vault.signIn()
    expect((await vault.api('/accounts/security-stamp', 'POST', { masterPasswordHash: WRONG })).status).toBe(400)
    expect((await vault.api('/sync')).status).toBe(200)
    expect((await vault.api('/accounts/security-stamp', 'POST', { masterPasswordHash: HASH })).status).toBe(200)
    expect((await vault.api('/sync')).status).toBe(401)
    expect((await refresh(refresh_token)).status).toBe(400)
    expect((await vault.web('/ciphers', 'POST', { type: 1, name: enc(1) }, stamp)).status).toBe(409)
    expect((await token(vault.email)).status).toBe(200)
  })

  it('answers the default KDF for an email without a vault, as for a real one', async () => {
    const vault = await owner()
    const prelogin = async (email: string) => (await call('/identity/accounts/prelogin/password', { method: 'POST', body: { email }, headers: { Origin: 'x://y' } })).json<Record<string, unknown>>()
    expect(await prelogin('tidak.ada@example.test')).toEqual({ ...await prelogin(vault.email), salt: 'tidak.ada@example.test' })
  })
})

describe('key rotation', () => {
  async function world() {
    const { mine, other } = await two()
    const home = await folder(mine, 1)
    const items = [await make(mine, 1, { folderId: home.id }), await make(mine, 2)]
    await mine.api(`/ciphers/${items[1]!.id}/delete`, 'PUT')
    await make(other, 3)
    const { ciphers } = await mine.contents()
    const body = {
      oldMasterKeyAuthenticationHash: HASH,
      accountUnlockData: { masterPasswordUnlockData: { kdfType: 0, kdfIterations: 600_000, email: mine.email, masterKeyAuthenticationHash: NEXT, masterKeyEncryptedUserKey: enc('rotated'), masterPasswordSalt: mine.email }, emergencyAccessUnlockData: [], organizationAccountRecoveryUnlockData: [] },
      accountKeys: { userKeyEncryptedAccountPrivateKey: enc('private'), accountPublicKey: PUBLIC_KEY },
      accountData: { ciphers: ciphers.map((cipher, n) => ({ ...cipher, name: enc(`new-${n}`), lastKnownRevisionDate: cipher.revisionDate })), folders: [{ id: home.id, name: enc('new-folder') }], sends: [] },
      newUserKeyId: HEX,
    }
    const everything = () => query('SELECT a.*, c.id AS cipher, c.data, c.folder_id, c.updated_at AS at, f.name AS folder FROM vaultkit_accounts a LEFT JOIN vaultkit_ciphers c ON c.account_id = a.id LEFT JOIN vaultkit_folders f ON f.account_id = a.id ORDER BY c.rowid')
    const rotate = (change: Record<string, unknown> = {}) => mine.api('/accounts/key-management/rotate-user-account-keys', 'POST', { ...body, ...change })
    return { mine, other, home, body, ciphers, everything, rotate }
  }

  it('replaces the key, every item (the trash too), and every folder in one go', async () => {
    const { mine, other, home, ciphers, rotate } = await world()
    const theirs = await other.contents()
    expect((await rotate()).status).toBe(200)
    expect(await accountRow()).toMatchObject({ key: enc('rotated'), private_key: enc('private'), public_key: PUBLIC_KEY, user_key_id: HEX })
    const after = await mine.contents()
    expect(after.ciphers).toMatchObject(ciphers.map((cipher, n) => ({ id: cipher.id, name: enc(`new-${n}`), folderId: cipher.folderId, deletedDate: cipher.deletedDate })))
    expect(after.folders).toMatchObject([{ id: home.id, name: enc('new-folder') }])
    expect((await mine.api('/sync')).status).toBe(401)
    expect((await token(mine.email)).status).toBe(400)
    expect((await token(mine.email, NEXT)).status).toBe(200)
    expect(await other.contents()).toEqual(theirs)
  })

  it('changes nothing for a request that does not cover everything exactly', async () => {
    const { other, body, everything, rotate, mine } = await world()
    const before = await everything()
    const { accountData: data, accountUnlockData: unlock, accountKeys } = body
    const [first, second] = data.ciphers as unknown as [Cipher, Cipher]
    const foreign = (await other.contents()).ciphers[0]!
    const unlockWith = (change: Record<string, unknown>) => ({ accountUnlockData: { ...unlock, masterPasswordUnlockData: { ...unlock.masterPasswordUnlockData, ...change } } })
    const wrong: Record<string, Record<string, unknown>> = {
      'a missing item': { accountData: { ...data, ciphers: [first] } }, 'an item twice': { accountData: { ...data, ciphers: [first, first] } }, 'one too many': { accountData: { ...data, ciphers: [first, second, second] } },
      'a foreign item': { accountData: { ...data, ciphers: [first, foreign] } }, 'an extra foreign item': { accountData: { ...data, ciphers: [first, second, foreign] } },
      'an item in the clear': { accountData: { ...data, ciphers: [first, { ...second, name: 'terbaca' }] } }, 'an item without an id': { accountData: { ...data, ciphers: [first, { ...second, id: undefined }] } },
      'an old item': { accountData: { ...data, ciphers: [first, { ...second, lastKnownRevisionDate: '2020-01-01T00:00:00.000Z' }] } },
      'no folder': { accountData: { ...data, folders: [] } }, 'a folder in the clear': { accountData: { ...data, folders: [{ ...data.folders[0], name: 'terbaca' }] } }, 'a Send': { accountData: { ...data, sends: [{ id: 'x' }] } }, 'no data': { accountData: null },
      'another public key': { accountKeys: { ...accountKeys, accountPublicKey: btoa('y'.repeat(200)) } }, 'a private key in the clear': { accountKeys: { ...accountKeys, userKeyEncryptedAccountPrivateKey: 'x' } },
      'another KDF': unlockWith({ kdfIterations: 700_000 }), 'another email': unlockWith({ email: 'lain@example.test' }), 'no new key': unlockWith({ masterKeyEncryptedUserKey: null }), 'a wrong key id': { newUserKeyId: 'x' },
      'a wrong password': { oldMasterKeyAuthenticationHash: WRONG },
    }
    for (const [name, change] of Object.entries(wrong)) {
      const response = await rotate(change)
      expect(response.status, name).toBe(400)
      expect(await response.text()).not.toContain('terbaca')
      await mine.api('/accounts/verify-password', 'POST', { masterPasswordHash: HASH }) // clears the counter of tries
    }
    expect(await everything()).toEqual(before)
    expect((await mine.api('/sync')).status).toBe(200)
    expect((await rotate()).status).toBe(200)
  })

  it('refuses a save under the old key that arrives after the rotation', async () => {
    const { mine, rotate, ciphers } = await world()
    const { env } = await import('cloudflare:workers')
    const { database } = await import('@/server/db')
    const [account] = await query<{ id: string; stamp: string }>('SELECT id, security_stamp AS stamp FROM vaultkit_accounts ORDER BY rowid')
    expect((await rotate()).status).toBe(200)
    expect(await database(env).vaultkitSaveCipher(account!, ciphers[0]!.id, null, '{}', null)).toBe('signed-out')
    expect((await mine.contents()).ciphers[0]).toMatchObject({ name: enc('new-0') })
  })
})
