import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { decryptSecret } from '@/features/settings/crypto'
import { database, type Db } from '@/server/db'
import { parseAccountInput, parseAccountPatch, parseCredentials, parseTokenInput, parseTokenPatch } from './contract'

let db: DurableObjectStub<Db>
beforeEach(() => { db = database(env) })
const credentials = {
  client_email: 'sheets@example.iam.gserviceaccount.com',
  project_id: 'proyek',
  private_key: '-----BEGIN PRIVATE KEY-----\nAQID\n-----END PRIVATE KEY-----',
}
const createAccount = (name: string) => db.sheetapiCreateAccount({ name, credentials })
const storedAccount = (id: number) => runInDurableObject(db, (_, state) => state.storage.sql.exec<{
  key_id: string; private_key_enc: string
}>('SELECT key_id, private_key_enc FROM sheetapi_accounts WHERE id = ?', id).one())

describe('SheetAPI credentials and storage', () => {
  it('accepts object, JSON, and UTF-8 base64 credentials; rejects malformed imports and account/token writes', () => {
    const input = { ...credentials, project_id: 'próyek' }
    const text = JSON.stringify(input)
    const encoded = btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    for (const example of [input, text, encoded]) expect(parseAccountInput({ name: ' Utama ', credentials: example })).toEqual({ name: 'Utama', credentials: input })
    for (const bad of ['{}', '????', { ...input, client_email: 'missing-domain' }, { ...input, private_key: '-----BEGIN PRIVATE KEY-----\nA=\n-----END PRIVATE KEY-----' }]) {
      expect(parseCredentials(bad)).toBeNull()
    }
    expect(parseAccountPatch({ is_default: false })).toBeNull()
    expect(parseAccountPatch({})).toBeNull()
    expect(parseTokenInput({ name: 'Token', account_id: 0 })).toBeNull()
    expect(parseTokenPatch({ active: 'false' })).toBeNull()
    expect(parseTokenPatch({ active: false })).toEqual({ active: false })
  })

  it('encrypts private keys with per-version AAD and never exposes them in account metadata', async () => {
    const account = await createAccount('Utama')
    const first = await storedAccount(account.id)
    expect(first.private_key_enc).toMatch(/^v1:/)
    expect(await decryptSecret(env.SETTINGS_KEY, `sheetapi.account.${first.key_id}`, first.private_key_enc)).toBe(credentials.private_key)
    for (const row of [account, await db.sheetapiGetAccount(account.id), ...(await db.sheetapiListAccounts())]) {
      expect(row).toEqual({
        id: account.id, name: 'Utama', client_email: credentials.client_email, project_id: credentials.project_id,
        is_default: true, token_count: 0, created_at: expect.any(Number), updated_at: expect.any(Number),
      })
    }
    const next = { ...credentials, private_key: '-----BEGIN PRIVATE KEY-----\nBAUG\n-----END PRIVATE KEY-----' }
    await db.sheetapiUpdateAccount(account.id, { credentials: next })
    const second = await storedAccount(account.id)
    expect(second.key_id).not.toBe(first.key_id)
    await expect(decryptSecret(env.SETTINGS_KEY, `sheetapi.account.${first.key_id}`, second.private_key_enc)).rejects.toThrow()
    expect(await db.sheetapiAccountAccess(account.id)).toEqual({ accountId: account.id, keyId: second.key_id, credentials: next })
  })

  it('stores only the token hash and prefix, and honors activation, reassignment, and revocation', async () => {
    const first = await createAccount('Utama')
    const second = await createAccount('Cadangan')
    expect(await db.sheetapiCreateToken({ name: 'Hilang', account_id: 999 })).toBeNull()
    const { token, plaintext } = (await db.sheetapiCreateToken({ name: 'Integrasi', account_id: first.id }))!
    expect(plaintext).toMatch(/^shapi_[A-Za-z0-9_-]{43}$/)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(plaintext))
    const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
    const stored = await runInDurableObject(db, (_, state) => state.storage.sql.exec('SELECT * FROM sheetapi_tokens').one())
    expect(stored.token_hash).toBe(hash)
    expect(stored.token_prefix).toBe(plaintext.slice(0, 12))
    expect(Object.values(stored)).not.toContain(plaintext)
    expect((await db.sheetapiListTokens()).items).toEqual([token])
    expect(token).not.toHaveProperty('token_hash')
    expect(await db.sheetapiResolveToken(plaintext)).toMatchObject({ tokenId: token.id, accountId: first.id, lastUsedAt: null, credentials })
    expect((await db.sheetapiGetAccount(first.id))?.token_count).toBe(1)
    expect((await db.sheetapiUpdateToken(token.id, { active: false }))?.active).toBe(false)
    expect(await db.sheetapiResolveToken(plaintext)).toBeNull()
    expect(await db.sheetapiDeleteAccount(first.id)).toBe('in-use')
    expect(await db.sheetapiUpdateToken(token.id, { account_id: 999 })).toBeNull()
    expect(await db.sheetapiUpdateToken(token.id, { active: true, account_id: second.id, name: 'Baru' })).toMatchObject({ account_name: 'Cadangan', active: true, name: 'Baru' })
    expect((await db.sheetapiResolveToken(plaintext))?.accountId).toBe(second.id)
    expect(await db.sheetapiDeleteAccount(first.id)).toBe('deleted')
    expect(await db.sheetapiDeleteToken(token.id)).toBe(true)
    expect(await db.sheetapiResolveToken(plaintext)).toBeNull()
  })

  it('hands the default to the oldest surviving account and creates a new default after the last is deleted', async () => {
    expect(await db.sheetapiAccountAccess()).toBeNull()
    const first = await createAccount('Pertama')
    const second = await createAccount('Kedua')
    const third = await createAccount('Ketiga')
    expect((await db.sheetapiListAccounts()).filter(row => row.is_default).map(row => row.id)).toEqual([first.id])
    expect(await db.sheetapiUpdateAccount(999, { is_default: true })).toBeNull()
    await db.sheetapiUpdateAccount(third.id, { is_default: true })
    expect((await db.sheetapiAccountAccess())?.accountId).toBe(third.id)
    await db.sheetapiDeleteAccount(third.id)
    expect((await db.sheetapiAccountAccess())?.accountId).toBe(first.id)
    await db.sheetapiDeleteAccount(first.id)
    expect((await db.sheetapiAccountAccess())?.accountId).toBe(second.id)
    await db.sheetapiDeleteAccount(second.id)
    expect(await db.sheetapiAccountAccess()).toBeNull()
    expect((await createAccount('Baru')).is_default).toBe(true)
  })

  it('records usage only through a throttled touch', async () => {
    const account = await createAccount('Utama')
    const { token, plaintext } = (await db.sheetapiCreateToken({ name: 'Integrasi', account_id: account.id }))!
    expect((await db.sheetapiResolveToken(plaintext))?.lastUsedAt).toBeNull()
    await db.sheetapiTouchToken(token.id)
    expect((await db.sheetapiResolveToken(plaintext))?.lastUsedAt).toEqual(expect.any(Number))
    const ageToken = (age: number) => runInDurableObject(db, (_, state) => state.storage.sql.exec<{ last_used_at: number }>(
      'UPDATE sheetapi_tokens SET last_used_at = unixepoch() - ? WHERE id = ? RETURNING last_used_at', age, token.id).one().last_used_at)
    const recent = await ageToken(30)
    await db.sheetapiTouchToken(token.id)
    expect((await db.sheetapiResolveToken(plaintext))?.lastUsedAt).toBe(recent)
    const old = await ageToken(120)
    await db.sheetapiTouchToken(token.id)
    expect((await db.sheetapiResolveToken(plaintext))!.lastUsedAt).toBeGreaterThan(old)
  })
})
