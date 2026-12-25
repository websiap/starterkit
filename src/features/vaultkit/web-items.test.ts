import { describe, expect, it } from 'vitest'
import { bootstrapAdmin, call, loginName } from '../../../tests/helpers'
import { decryptText, encryptText, encryptWith, makeVaultKeys, sha256B64, unlockWith, vaultKey, type VaultKey } from './app/crypto'
import { DEFAULT_OPTIONS, generatePassword, KINDS as CHARS } from './app/generator'
import { CARD, emptyForm, filterItems, LOGIN, NOTE, openDetail, openFolder, openItem, sealForm, SSH, trashDaysLeft, websiteLink, type RawCipher } from './app/items'
import { parseTotp, totpCode } from './app/totp'

// The browser side of the web vault with real keys: items made on the web and through the Bitwarden API, and edits that
// lose nothing.

const PASSWORD = 'kopi pagi di teras belakang'
const ITERATIONS = 100_000
const random = () => crypto.getRandomValues(new Uint8Array(64))
const ownKey = async (userKey: VaultKey) => {
  const raw = random()
  return { key: await vaultKey(raw), wrapped: await encryptWith(raw, userKey) }
}

/** A vault turned on and unlocked as the page does it, and a Bearer token as a Bitwarden client has. */
async function world() {
  const { cookie } = await bootstrapAdmin()
  const email = loginName('owner')
  await call('/api/vaultkit/setup', { method: 'POST', cookie, body: await makeVaultKeys(PASSWORD, email, ITERATIONS) })
  const unlocking = await unlockWith(PASSWORD, email, ITERATIONS)
  const { key: wrapped, stamp } = await (await call('/api/vaultkit/unlock', { method: 'POST', cookie, body: { masterPasswordHash: unlocking.hash } })).json<{ key: string; stamp: string }>()
  const { exports } = await import('cloudflare:workers')
  const token = await (await exports.default.fetch('http://example.com/identity/connect/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'password', username: email, password: unlocking.hash, scope: 'api offline_access', client_id: 'cli' }),
  })).json<{ access_token: string }>()
  const auth = { Authorization: `Bearer ${token.access_token}` }
  const web = async (path: string, method = 'GET', body?: Record<string, unknown>) => (await call(`/api/vaultkit${path}`, { method, cookie, headers: { 'X-Vault-Stamp': stamp }, ...(body ? { body } : {}) })).json<RawCipher>()
  const client = async (path: string, method = 'GET', body?: Record<string, unknown>) => (await call(`/api${path}`, { method, headers: auth, ...(body ? { body } : {}) })).json<RawCipher>()
  return { web, client, userKey: await unlocking.open(wrapped) }
}

it('counts the days an item stays in the trash', () => {
  const day = 86_400_000
  const at = Date.parse('2026-12-01T00:00:00.000Z')
  expect([0, 1, 29.5, 30, 45].map(days => trashDaysLeft('2026-12-01T00:00:00.000Z', at + days * day))).toEqual([30, 29, 1, 0, 0])
})

describe('items between the web and the Bitwarden API', () => {
  it('opens an item made on the web with the user key a client has', async () => {
    const { web, client, userKey } = await world()
    const form = { ...emptyForm(LOGIN), name: 'Bank Ünïk 🏦', notes: 'baris 1\nbaris 2', favorite: true, websites: [{ from: null, uri: ' https://bank.example/masuk ' }, { from: null, uri: '' }] }
    form.values = { username: 'sari', password: 'rahasia-123', totp: '' }
    const { id } = await web('/ciphers', 'POST', await sealForm(null, null, form, userKey))
    const got = await client(`/ciphers/${id}`) as RawCipher & { login: { username: string; password: string; totp: null; uris: { uri: string; uriChecksum: string; match: null }[] } }
    expect(got).toMatchObject({ type: 1, favorite: true, login: { totp: null } })
    expect(await decryptText(String(got.name), userKey)).toBe('Bank Ünïk 🏦')
    expect(await decryptText(got.login.password, userKey)).toBe('rahasia-123')
    expect(got.login.uris).toHaveLength(1)
    expect(await decryptText(got.login.uris[0]!.uri, userKey)).toBe('https://bank.example/masuk')
    expect(await decryptText(got.login.uris[0]!.uriChecksum, userKey)).toBe(await sha256B64('https://bank.example/masuk'))
    expect(JSON.stringify(got)).not.toContain('sari')
  })

  it.each([['with its own key', true], ['with the user key', false]])('opens and edits an item a client made %s, and keeps the rest', async (_, own) => {
    const { web, client, userKey } = await world()
    const item = own ? await ownKey(userKey) : { key: userKey, wrapped: null }
    const e = (value: string) => encryptText(value, item.key)
    const uri = { uri: await e('https://a.example'), uriChecksum: await e(await sha256B64('https://a.example')), match: 3 }
    const original = {
      type: 1, name: await e('Lama'), notes: await e('catatan'), key: item.wrapped, reprompt: 1, folderId: null, favorite: false, archivedDate: null, futureField: { a: [1, 2] },
      fields: [{ type: 1, name: await e('PIN'), value: await e('9876'), linkedId: null }],
      passwordHistory: [{ password: await e('dulu'), lastUsedDate: '2026-01-01T00:00:00.000Z' }],
      login: { username: await e('budi'), password: await e('sandi-lama'), totp: await e('JBSWY3DPEHPK3PXP'), autofillOnPageLoad: true, uris: [uri], fido2Credentials: [{ credentialId: await e('id'), counter: await e('0') }] },
    }
    await client('/ciphers', 'POST', original)
    const raw = (await web('/vault') as unknown as { ciphers: RawCipher[] }).ciphers[0]!
    expect(await openItem(raw, userKey)).toMatchObject({ name: 'Lama', username: 'budi', websites: ['https://a.example'], problem: null })
    const detail = await openDetail(raw, userKey)
    expect(detail).toMatchObject({ locked: null, passkeys: 1, custom: [{ name: 'PIN', value: '9876', kind: 1 }], history: [{ password: 'dulu' }], form: { notes: 'catatan', values: { password: 'sandi-lama' } } })

    // Only the name: every other value keeps its bytes.
    const renamed = await web(`/ciphers/${raw.id}`, 'PUT', { ...await sealForm(raw, detail.form, { ...detail.form, name: 'Baru' }, userKey), lastKnownRevisionDate: raw.revisionDate })
    const { name: _name, ...kept } = original
    expect(renamed).toMatchObject(kept)
    expect(await decryptText(String(renamed.name), item.key)).toBe('Baru')

    // The password and a second website: the old password goes to the history, the first website is untouched.
    const next = { ...detail.form, name: 'Baru', values: { ...detail.form.values, password: 'sandi-baru' }, websites: [...detail.form.websites, { from: null, uri: 'b.example' }] }
    await web(`/ciphers/${raw.id}`, 'PUT', { ...await sealForm(renamed, { ...detail.form, name: 'Baru' }, next, userKey), lastKnownRevisionDate: renamed.revisionDate })
    const final = await client(`/ciphers/${raw.id}`) as RawCipher & { login: Record<string, unknown> & { password: string; uris: { uri: string }[] }; passwordHistory: unknown[] }
    expect(final).toMatchObject({ key: item.wrapped, reprompt: 1, futureField: original.futureField, fields: original.fields })
    expect(final.passwordHistory).toMatchObject([{ password: original.login.password }, original.passwordHistory[0]])
    expect(final.login).toMatchObject({ username: original.login.username, totp: original.login.totp, fido2Credentials: original.login.fido2Credentials, passwordRevisionDate: expect.any(String) })
    expect(await decryptText(final.login.password, item.key)).toBe('sandi-baru')
    expect(final.login.uris).toHaveLength(2)
    expect(final.login.uris[0]).toEqual(uri)
    expect(await decryptText(final.login.uris[1]!.uri, item.key)).toBe('b.example')
  })
})

describe('items the web cannot read or edit', () => {
  const raw = (extra: Record<string, unknown>): RawCipher => ({ id: 'x', type: 1, folderId: null, favorite: false, reprompt: 0, revisionDate: '', deletedDate: null, ...extra })

  it('lists them with the reason and locks the edit', async () => {
    const key = await vaultKey(random())
    const other = await vaultKey(random())
    const sealed = await openItem(raw({ name: null, data: '{"format_version":1,"wrapped_cek":"2.a|b|c","envelope":"x"}' }), key)
    expect(sealed).toMatchObject({ name: 'Item tidak terbaca', problem: expect.stringContaining('format baru') })
    expect((await openItem(raw({ name: await encryptText('A', other) }), key)).problem).not.toBeNull()
    expect((await openItem(raw({ name: await encryptText('A', key), key: await encryptWith(random(), other) }), key)).problem).not.toBeNull()
    expect((await openItem(raw({ name: '7.AAAA' }), key)).problem).not.toBeNull()

    const half = raw({ name: await encryptText('A', key), login: { username: await encryptText('u', key), password: await encryptText('p', other) } })
    expect(await openItem(half, key)).toMatchObject({ name: 'A', problem: null })
    expect(await openDetail(half, key)).toMatchObject({ locked: expect.stringContaining('tidak terbaca'), form: { values: { username: 'u' } } })
    expect((await openDetail(raw({ name: await encryptText('A', key), data: 'x' }), key)).locked).not.toBeNull()
    expect((await openDetail(raw({ type: 6, name: await encryptText('A', key), bankAccount: {} }), key)).locked).not.toBeNull()
    expect(await openFolder({ id: 'f', name: await encryptText('F', other) }, key)).toMatchObject({ readable: false })
  })

  it('renames an SSH key without touching the key pair', async () => {
    const key = await vaultKey(random())
    const sshKey = { privateKey: await encryptText('PRIVATE', key), publicKey: await encryptText('ssh-ed25519 A', key), keyFingerprint: await encryptText('SHA256:x', key) }
    const item = raw({ type: SSH, name: await encryptText('server', key), sshKey })
    const { form, locked } = await openDetail(item, key)
    expect(locked).toBeNull()
    expect(form.values).toEqual({ privateKey: 'PRIVATE', publicKey: 'ssh-ed25519 A', keyFingerprint: 'SHA256:x' })
    expect((await sealForm(item, form, { ...form, name: 'baru', values: {} }, key)).sshKey).toEqual(sshKey)
  })

  it('makes the shape clients expect for a note and a card, and clears an emptied value', async () => {
    const key = await vaultKey(random())
    expect(await sealForm(null, null, { ...emptyForm(NOTE), name: 'N' }, key)).toMatchObject({ type: 2, secureNote: { type: 0 }, notes: null })
    const card = { ...emptyForm(CARD), name: 'K' }
    const body = await sealForm(null, null, { ...card, values: { ...card.values, number: '4111' } }, key)
    expect(body).toMatchObject({ card: { brand: null, number: expect.stringMatching(/^2\./) } })
    const made = raw({ ...body })
    const { form } = await openDetail(made, key)
    expect(await sealForm(made, form, { ...form, values: { ...form.values, number: '' } }, key)).toMatchObject({ card: { number: null } })
  })
})

describe('list filter and links', () => {
  it('filters by words, type, folder, favourite, and trash', async () => {
    const item = (name: string, raw: Partial<RawCipher>, username = '') => ({ raw: { id: name, type: 1, folderId: null, favorite: false, reprompt: 0, revisionDate: '', deletedDate: null, ...raw } as RawCipher, name, username, websites: ['toko.example'], problem: null })
    const items = [item('Zeta', { favorite: true }), item('alfa', { folderId: 'f' }, 'sari'), item('Rek', { type: 6 }), item('Buang', { deletedDate: 'x' })]
    const none = { query: '', type: null, folder: null, favorite: false, trash: false } as const
    const names = (filter: Partial<Parameters<typeof filterItems>[1]>) => filterItems(items, { ...none, ...filter }).map(found => found.name)
    expect(names({})).toEqual(['alfa', 'Rek', 'Zeta'])
    expect(names({ query: 'SARI toko' })).toEqual(['alfa'])
    expect(names({ type: 'other' })).toEqual(['Rek'])
    expect(names({ folder: 'f' })).toEqual(['alfa'])
    expect(names({ folder: 'none', type: 1 })).toEqual(['Zeta'])
    expect(names({ favorite: true })).toEqual(['Zeta'])
    expect(names({ trash: true })).toEqual(['Buang'])
  })

  it('links only to http and https', () => {
    expect(websiteLink('bank.example')).toBe('https://bank.example/')
    expect(websiteLink('router.example:8080/x')).toBe('https://router.example:8080/x')
    expect(websiteLink('http://a.example')).toBe('http://a.example/')
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'androidapp://com.example', 'bukan alamat', '']) expect(websiteLink(bad), bad).toBeNull()
  })
})

describe('TOTP', () => {
  // RFC 6238 appendix B, 8 digits. The secrets are the ASCII digits 1234567890... of 20, 32, and 64 bytes.
  const b32 = (text: string) => {
    const bits = [...text].map(char => char.charCodeAt(0).toString(2).padStart(8, '0')).join('')
    return (bits.match(/.{1,5}/g) ?? []).map(chunk => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'[parseInt(chunk.padEnd(5, '0'), 2)]).join('')
  }
  const secret = (length: number) => b32('1234567890'.repeat(7).slice(0, length))
  it.each([
    ['SHA1', 20, 59, '94287082'], ['SHA256', 32, 59, '46119246'], ['SHA512', 64, 59, '90693936'],
    ['SHA1', 20, 1111111109, '07081804'], ['SHA256', 32, 1111111109, '68084774'], ['SHA512', 64, 20000000000, '47863826'],
  ])('matches RFC 6238: %s at %i, %i', async (algorithm, length, at, code) => {
    const totp = parseTotp(`otpauth://totp/Contoh:sari?secret=${secret(length)}&algorithm=${algorithm}&digits=8&period=30`)!
    expect(await totpCode(totp, at * 1000)).toEqual({ code, left: 30 - at % 30 })
  })
  it('reads plain base32 with spaces, and Steam', async () => {
    expect((await totpCode(parseTotp('gezd gnbv gy3t qojq gezd gnbv gy3t qojq')!, 59_000)).code).toBe('287082')
    const steam = parseTotp(`steam://${secret(20)}`)!
    expect((await totpCode(steam, 59_000)).code).toMatch(/^[23456789BCDFGHJKMNPQRTVWXY]{5}$/)
  })
  it('refuses what is not a secret', () => {
    for (const bad of ['', 'bukan!', 'otpauth://totp/x?issuer=y', 'otpauth://hotp/x?secret=GEZDGNBV&counter=1', 'otpauth://totp/x?secret=GEZDGNBV&period=0']) expect(parseTotp(bad), bad).toBeNull()
  })
})

describe('password generator', () => {
  it('has the length and every chosen kind, and nothing else', () => {
    for (let i = 0; i < 50; i++) {
      const password = generatePassword(DEFAULT_OPTIONS)
      expect(password).toHaveLength(20)
      for (const set of Object.values(CHARS)) expect([...password].some(char => set.includes(char))).toBe(true)
      expect(generatePassword({ length: 8, upper: false, lower: false, digits: true, symbols: false })).toMatch(/^[2-9]{8}$/)
    }
    expect(generatePassword({ ...DEFAULT_OPTIONS, length: 9999 })).toHaveLength(64)
    expect(generatePassword({ length: 12, upper: false, lower: false, digits: false, symbols: false })).toMatch(/^[a-z]{12}$/)
  })
})
