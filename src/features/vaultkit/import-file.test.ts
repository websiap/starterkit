import { describe, expect, it } from 'vitest'
import { decryptText, encryptText, makeFileKey, vaultKey } from './app/crypto'
import { csvLine, parseCsv } from './app/csv'
import { decodeFile, planImport, readImport, sealImport, type Parsed, type Plan } from './app/import-file'
import { openItem, type RawCipher } from './app/items'

// Reading import files in the browser: Bitwarden JSON (plain, with a file password) and CSV, browser CSV. All data invented.

const key = () => vaultKey(crypto.getRandomValues(new Uint8Array(64)))
const bytes = (text: string) => new TextEncoder().encode(text)
const parsed = (text: string) => {
  const result = readImport(text)
  if ('open' in result) throw new Error('unexpectedly protected')
  return result
}
const plan = async (file: Parsed, items: RawCipher[] = [], userKey?: Awaited<ReturnType<typeof key>>): Promise<Plan> => {
  const k = userKey ?? await key()
  return planImport(file, { key: k, items: await Promise.all(items.map(raw => openItem(raw, k))), folders: [] })
}

describe('CSV', () => {
  it('reads quotes, doubled quotes, line breaks in values, every line ending, and a BOM', () => {
    const rows = parseCsv('\uFEFFname,note\r\n"a ""b"", c","satu\r\ndua"\rd,\n\n"",x')
    expect(rows).toEqual([
      { line: 1, values: ['name', 'note'], problem: null },
      { line: 2, values: ['a "b", c', 'satu\r\ndua'], problem: null },
      { line: 4, values: ['d', ''], problem: null },
      { line: 6, values: ['', 'x'], problem: null },
    ])
  })
  it('finds the separator from the header and reports a quote that never closes', () => {
    expect(parseCsv('a;b\n1,5;2')[1]!.values).toEqual(['1,5', '2'])
    expect(parseCsv('a\tb\n1\t2')[1]!.values).toEqual(['1', '2'])
    expect(parseCsv('a,b\n1,"2\n3,4')[1]!.problem).toContain('kutip')
    expect(parseCsv('a,b\n"1"x,2')[1]!.problem).toContain('kutip')
  })
  it('writes what it reads', () => {
    const values = ['a,b', ' "x" ', 'satu\ndua', '', '=1+1', ';']
    expect(parseCsv(`h1,h2,h3,h4,h5,h6\n${csvLine(values)}`)[1]!.values).toEqual(values)
  })
  it('stays fast on a large file', () => {
    const line = csvLine(['Situs', 'https://situs.example/masuk', 'sari', 'rahasia "satu"', 'baris\nbaris'])
    const start = Date.now()
    expect(parseCsv(`name,url,username,password,note\n${`${line}\n`.repeat(20_000)}`)).toHaveLength(20_001)
    expect(Date.now() - start).toBeLessThan(3000)
  })
})

describe('files of browsers and Bitwarden CSV', () => {
  it('reads a Chrome CSV with the columns in another order, and names the rows it cannot read', async () => {
    const file = parsed([
      'Password,username,URL,name,note',
      'p1,sari,https://toko.example/masuk,Toko,"satu\ndua"',
      'p2,budi,https://www.bank.example/,,',
      'p3,ani,android://abc==@com.contoh.app/,,',
      'p4,kurang,https://x.example',
      ',,,,',
    ].join('\n'))
    expect(file.source).toContain('browser')
    expect(file.items.map(({ item }) => item)).toMatchObject([
      { type: 1, name: 'Toko', notes: 'satu\ndua', login: { username: 'sari', password: 'p1', uris: [{ uri: 'https://toko.example/masuk' }] } },
      { name: 'bank.example', login: { password: 'p2' } },
      { name: 'com.contoh.app', login: { uris: [{ uri: 'androidapp://com.contoh.app' }] } },
    ])
    expect(file.problems).toEqual([
      { where: 'Baris 6', reason: expect.stringContaining('kolom') },
      { where: 'Baris 7', reason: expect.stringContaining('kosong') },
    ])
  })

  it('reads a Bitwarden CSV: folder, favourite, note, custom fields, several websites', () => {
    const file = parsed([
      'folder,favorite,type,name,notes,fields,reprompt,archivedDate,login_uri,login_username,login_password,login_totp',
      'Kerja,1,login,Email,,"PIN: 12: 34\nWarna: biru",1,,"https://a.example,https://b.example",sari,pw,JBSWY3DPEHPK3PXP',
      ',,note,Catatan,isi rahasia,,0,,,,,',
      ',,card,Kartu,,,0,,,,,',
    ].join('\r\n'))
    expect(file.folders).toEqual(['Kerja'])
    expect(file.items).toMatchObject([
      { folder: 0, item: { type: 1, name: 'Email', favorite: true, reprompt: 1, fields: [{ name: 'PIN: 12', value: '34', type: 0 }, { name: 'Warna', value: 'biru' }], login: { totp: 'JBSWY3DPEHPK3PXP', uris: [{ uri: 'https://a.example' }, { uri: 'https://b.example' }] } } },
      { folder: null, item: { type: 2, name: 'Catatan', notes: 'isi rahasia', secureNote: { type: 0 } } },
    ])
    expect(file.problems).toEqual([{ where: 'Baris 5', reason: expect.stringContaining('card') }])
  })

  it('splits the websites of a Bitwarden CSV, not a comma inside one', () => {
    const sites = (value: string) => (parsed(`type,name,login_uri\n${csvLine(['login', 'A', value])}`).items[0]!.item.login as { uris: { uri: string }[] }).uris.map(({ uri }) => uri)
    expect(sites('https://a.example/?a=1,2')).toEqual(['https://a.example/?a=1,2'])
    expect(sites('https://a.example/?a=1,2,androidapp://com.b,c.example, d.example/x')).toEqual(['https://a.example/?a=1,2', 'androidapp://com.b', 'c.example', 'd.example/x'])
    expect(sites('"https://a.example/?a=1,b.example",https://c.example')).toEqual(['https://a.example/?a=1,b.example', 'https://c.example'])
  })

  it('refuses other files with the reason', () => {
    expect(() => readImport('nama,kunci\na,b')).toThrow(/kolom/i)
    expect(() => readImport('')).toThrow(/kosong/)
    expect(() => readImport('{"items": ')).toThrow(/JSON/)
    expect(() => readImport('{"foo": 1}')).toThrow(/Bitwarden/)
    expect(() => readImport('name,url,username,password')).toThrow(/tidak berisi/)
    expect(() => decodeFile(new Uint8Array([0x61, 0xe9, 0x62]))).toThrow(/UTF-8/)
    expect(decodeFile(new Uint8Array([0xff, 0xfe, 0x61, 0x00]))).toBe('a')
    expect(() => decodeFile(new Uint8Array(21 * 1024 * 1024))).toThrow(/20 MB/)
  })
})

const JSON_FILE = {
  encrypted: false,
  folders: [{ id: 'f1', name: 'Kerja' }, { id: 'f2', name: 'Kosong' }],
  items: [
    { id: 'i1', organizationId: null, folderId: 'f1', type: 1, reprompt: 1, name: 'Bank', notes: null, favorite: true, archivedDate: '2026-12-01T00:00:00.000Z', somethingNew: 'mungkin rahasia',
      fields: [{ name: 'PIN', value: '9876', type: 1, linkedId: null }, { name: 'Nama', value: null, type: 3, linkedId: 100 }],
      login: { uris: [{ match: 3, uri: 'https://bank.example' }], username: 'sari', password: 'rahasia', totp: null, fido2Credentials: [{ credentialId: 'cid', keyType: 'public-key', counter: '0', discoverable: 'true', creationDate: '2026-01-01T00:00:00.000Z', userName: null }] },
      passwordHistory: Array.from({ length: 7 }, (_, i) => ({ password: `lama-${i}`, lastUsedDate: '2026-01-01T00:00:00.000Z' })) },
    { id: 'i2', type: 3, name: 'Kartu', card: { cardholderName: 'SARI', number: '4111', expMonth: 5, code: '123' } },
    { id: 'i3', type: 8, name: 'Paspor', passport: { surname: 'SARI', passportNumber: 'X123' } },
    { id: 'i4', type: 99, name: 'Aneh' },
    { id: 'i5', type: 2, name: 'Dibuang', deletedDate: '2026-12-01T00:00:00.000Z', secureNote: { type: 0 } },
  ],
}

describe('Bitwarden JSON', () => {
  it('keeps what a person has, names what it leaves out, and encrypts every value', async () => {
    const userKey = await key()
    const file = parsed(JSON.stringify(JSON_FILE))
    expect(file.items).toHaveLength(3)
    expect(file.unknown).toEqual(['somethingNew'])
    expect(file.problems).toEqual([{ where: 'Item 4 “Aneh”', reason: expect.stringContaining('99') }, { where: 'Item 5 “Dibuang”', reason: expect.stringContaining('sampah') }])
    const ready = await plan(file, [], userKey)
    const body = await sealImport(ready, false, userKey)
    const text = JSON.stringify(body)
    for (const secret of ['Bank', 'sari', 'SARI', 'rahasia', '9876', '4111', 'X123', 'cid', 'Kerja', 'lama-0', 'bank.example', 'somethingNew']) expect(text).not.toContain(secret)
    expect(body.folderRelationships).toEqual([{ key: 0, value: 0 }])
    expect(body.folders).toHaveLength(2)
    const [bank, card, passport] = body.ciphers as Record<string, any>[]
    expect(bank).toMatchObject({ type: 1, reprompt: 1, favorite: true, key: null, archivedDate: '2026-12-01T00:00:00.000Z', fields: [{ type: 1, linkedId: null }, { type: 3, linkedId: 100, value: null }] })
    expect(bank!.passwordHistory).toHaveLength(5)
    expect(bank!.login.uris[0].match).toBe(3)
    expect(bank!.login.fido2Credentials[0]).toMatchObject({ creationDate: '2026-01-01T00:00:00.000Z', userName: null })
    expect(await decryptText(bank!.login.fido2Credentials[0].credentialId, userKey)).toBe('cid')
    expect(await decryptText(card!.card.expMonth, userKey)).toBe('5')
    expect(await decryptText(passport!.passport.passportNumber, userKey)).toBe('X123')
  })

  it('opens a file with a password, and refuses a wrong one, Argon2id, and an account-restricted file', async () => {
    const fileKey = await makeFileKey('sandi file panjang', 'c2FsdA==', 5000)
    const protectedFile = {
      encrypted: true, passwordProtected: true, salt: 'c2FsdA==', kdfType: 0, kdfIterations: 5000,
      encKeyValidation_DO_NOT_EDIT: await encryptText('x', fileKey), data: await encryptText(JSON.stringify(JSON_FILE), fileKey),
    }
    const file = readImport(JSON.stringify(protectedFile))
    if (!('open' in file)) throw new Error('not recognized as protected')
    await expect(file.open('salah')).rejects.toThrow(/salah/)
    expect((await file.open('sandi file panjang')).items).toHaveLength(3)
    expect(() => readImport(JSON.stringify({ ...protectedFile, kdfType: 1, kdfMemory: 64, kdfParallelism: 4, kdfIterations: 3 }))).toThrow(/Argon2id/)
    expect(() => readImport(JSON.stringify({ ...protectedFile, kdfIterations: 900_000_000 }))).toThrow(/iterasi/i)
    expect(() => readImport(JSON.stringify({ encrypted: true, encKeyValidation_DO_NOT_EDIT: 'x', items: [] }))).toThrow(/akun/)
  })
})

describe('import preview', () => {
  const chrome = (rows: string[]) => parsed(['name,url,username,password,note', ...rows].join('\n'))
  const stored = async (rows: string[], userKey: Awaited<ReturnType<typeof key>>, extra: Record<string, unknown> = {}) =>
    (await sealImport(await plan(chrome(rows), [], userKey), false, userKey)).ciphers.map((cipher, i) =>
      ({ ...cipher, id: `v${i}`, folderId: null, revisionDate: '', deletedDate: null, ...extra }) as unknown as RawCipher)

  it('finds duplicates in the vault and inside the file, never by name alone', async () => {
    const userKey = await key()
    const items = await stored(['Toko,https://toko.example/,sari,pw,'], userKey)
    const result = await plan(chrome([
      'toko,https://toko.example,sari,pw,', // the same to a person
      'Toko,https://toko.example,sari,pw-lain,', // another password
      'Toko,https://toko.example,sari,pw,catatan', // another note
      'Baru,https://b.example,a,b,', 'Baru,https://b.example,a,b,',
    ]), items, userKey)
    expect(result.items.map(item => item.duplicate)).toEqual([true, false, false, false, true])
    expect((await sealImport(result, true, userKey)).ciphers).toHaveLength(3)
    expect((await sealImport(result, false, userKey)).ciphers).toHaveLength(5)
    const trashed = await stored(['Toko,https://toko.example/,sari,pw,'], userKey, { deletedDate: '2026-12-01T00:00:00.000Z' })
    expect((await plan(chrome(['Toko,https://toko.example,sari,pw,']), trashed, userKey)).items[0]!.duplicate).toBe(false)
  })

  it('does not call an item a duplicate when skipping it would lose a passkey', async () => {
    const userKey = await key()
    const withPasskey = { type: 1, name: 'Toko', login: { username: 'sari', password: 'pw', fido2Credentials: [{ credentialId: 'cid' }] } }
    const { fido2Credentials: _, ...plainLogin } = withPasskey.login
    const file = parsed(JSON.stringify({ encrypted: false, items: [{ ...withPasskey, login: plainLogin }, withPasskey] }))
    expect((await plan(file, [], userKey)).items.map(item => item.duplicate)).toEqual([false, false])
  })

  it('uses a folder the vault has, and makes no folder for skipped items', async () => {
    const userKey = await key()
    const file = parsed('folder,type,name,login_password\nKerja,login,A,x\nLain,login,B,y\nLain,login,B,y')
    const vault = { key: userKey, items: [], folders: [{ id: 'f-kerja', name: 'Kerja', readable: true }, { id: 'f-x', name: 'Lain', readable: false }] }
    const result = await planImport(file, vault)
    expect(result.folders).toEqual([{ name: 'Kerja', id: 'f-kerja' }, { name: 'Lain', id: null }])
    const body = await sealImport(result, true, userKey)
    expect(body.ciphers.map(cipher => cipher.folderId)).toEqual(['f-kerja', null])
    expect(body.folders).toHaveLength(1)
    expect(body.folderRelationships).toEqual([{ key: 1, value: 0 }])
  })
})
