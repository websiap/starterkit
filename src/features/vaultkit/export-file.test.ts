import { describe, expect, it } from 'vitest'
import { encryptText, encryptWith, vaultKey, type VaultKey } from './app/crypto'
import { makeExport } from './app/export-file'
import { planImport, readImport, sealImport, type Parsed } from './app/import-file'
import { openFolder, openItem, type Folder, type RawCipher } from './app/items'
import { fingerprint, hiddenParts } from './app/plain'

// Export files: everything readable is in them, what is not is named, and they import again. All data invented.

const random = () => crypto.getRandomValues(new Uint8Array(64))
const bare = { folderId: null, favorite: false, reprompt: 0, revisionDate: '2026-12-20T00:00:00.000Z', creationDate: '2026-12-01T00:00:00.000Z', deletedDate: null }
const SOURCE = {
  encrypted: false, folders: [{ id: 'a', name: 'Kerja, "utama"' }],
  items: [
    { type: 1, folderId: 'a', name: 'Bank Ünïk 🏦', notes: 'baris 1\nbaris 2', favorite: true, reprompt: 1, archivedDate: '2026-12-01T00:00:00.000Z',
      fields: [{ name: 'PIN', value: '98"76', type: 1 }, { name: 'Tautan', value: null, type: 3, linkedId: 100 }], passwordHistory: [{ password: 'lama', lastUsedDate: '2026-01-01T00:00:00.000Z' }],
      login: { username: 'sari', password: ' spasi, "kutip" ', totp: 'JBSWY3DPEHPK3PXP', uris: [{ uri: 'https://a.example/?a=1,2', match: 3 }, { uri: 'https://b.example' }], fido2Credentials: [{ credentialId: 'cid', counter: '0', discoverable: 'true', creationDate: '2026-01-01T00:00:00.000Z' }] } },
    { type: 1, name: 'Sederhana', fields: [{ name: 'Kota', value: 'Bogor', type: 0 }], login: { username: 'budi', password: '=1+1', uris: [{ uri: 'https://c.example' }] } },
    { type: 2, name: 'Catatan', notes: 'isi rahasia' },
    { type: 3, name: 'Kartu', card: { number: '4111', code: '123' } }, { type: 4, name: 'Identitas', identity: { firstName: 'Sari' } }, { type: 5, name: 'Kunci', sshKey: { privateKey: 'k' } },
    { type: 6, name: 'Rekening', bankAccount: { accountNumber: '77' } }, { type: 7, name: 'SIM', driversLicense: { licenseNumber: 'B1' } }, { type: 8, name: 'Paspor', passport: { passportNumber: 'X1' } },
  ],
}
const read = (text: string): Parsed => { const file = readImport(text); if ('open' in file) throw new Error('protected'); return file }
const all = (file: Parsed) => file.items.map(({ item, folder }) => [fingerprint(item), hiddenParts(item), folder === null ? null : file.folders[folder], item.favorite, item.reprompt, item.archivedDate, item.fields, (item.login as { uris?: unknown } | undefined)?.uris])

async function world() {
  const key = await vaultKey(random())
  const plan = await planImport(read(JSON.stringify(SOURCE)), { key, items: [], folders: [] })
  const body = await sealImport(plan, false, key)
  const folders = await Promise.all(body.folders.map((folder, i) => openFolder({ id: `f${i}`, name: folder.name }, key)))
  const raws = body.ciphers.map((cipher, i) => ({ ...bare, ...cipher, id: `v${i}`, folderId: body.folderRelationships.some(link => link.key === i) ? 'f0' : null }) as unknown as RawCipher)
  return { key, folders, raws }
}
const make = async (raws: RawCipher[], folders: Folder[], key: VaultKey, ...rest: [Parameters<typeof makeExport>[2], string?, number?]) =>
  makeExport({ items: await Promise.all(raws.map(raw => openItem(raw, key))), folders }, key, ...rest)

describe('export', () => {
  it('plain and protected JSON import again with everything', async () => {
    const { key, folders, raws } = await world()
    const plain = await make(raws, folders, key, 'json')
    expect(plain).toMatchObject({ items: 9, missing: [] })
    expect(all(read(plain.content))).toEqual(all(read(JSON.stringify(SOURCE))))
    expect(read(plain.content).unknown).toEqual([])
    const locked = await make(raws, folders, key, 'protected', 'sandi file', 5000)
    expect(JSON.parse(locked.content)).toMatchObject({ encrypted: true, passwordProtected: true, kdfType: 0, kdfIterations: 5000 })
    for (const secret of ['sari', 'Bank', 'Kerja', 'items']) expect(locked.content).not.toContain(secret)
    const file = readImport(locked.content)
    if (!('open' in file)) throw new Error('not protected')
    expect(all(await file.open('sandi file'))).toEqual(all(read(plain.content)))
    await expect(file.open('salah')).rejects.toThrow(/salah/)
  })

  it('CSV imports again, and names what it cannot hold', async () => {
    const { key, folders, raws } = await world()
    const csv = await make(raws, folders, key, 'csv')
    expect(csv.items).toBe(3)
    expect(csv.missing).toEqual([
      { name: 'Bank Ünïk 🏦', reason: expect.stringMatching(/passkey.*riwayat kata sandi.*pencocokan.*isian khusus/) },
      ...['Kartu', 'Identitas', 'Kunci', 'Rekening', 'SIM', 'Paspor'].map(name => ({ name, reason: expect.stringContaining('Tidak ikut') })),
    ])
    const again = read(csv.content)
    expect(again.problems).toEqual([])
    expect(again.items.map(({ item }) => fingerprint(item))).toEqual(read(JSON.stringify(SOURCE)).items.slice(0, 3).map(({ item }) => fingerprint(item)))
    expect(again.items[0]).toMatchObject({ folder: 0, item: { favorite: true, reprompt: 1, archivedDate: '2026-12-01T00:00:00.000Z' } })
    expect(again.folders).toEqual(['Kerja, "utama"'])
  })

  it('names items in the trash, unreadable ones, and single values that cannot be read', async () => {
    const { key, folders, raws } = await world()
    const other = await vaultKey(random())
    const strange = await encryptText('x', other)
    const [first, second, third, fourth] = raws as [RawCipher, RawCipher, RawCipher, RawCipher]
    const file = await make([
      { ...first, deletedDate: '2026-12-20T00:00:00.000Z' }, { ...second, login: { username: await encryptText('budi', key), password: strange } } as RawCipher,
      { ...third, name: strange }, { ...fourth, name: null, data: '{}' } as unknown as RawCipher,
    ], [...folders, { id: 'x', name: 'Folder tidak terbaca', readable: false }], key, 'json')
    expect(file.items).toBe(1)
    expect(file.missing.map(({ name, reason }) => `${name}: ${reason}`)).toEqual([
      expect.stringContaining('Folder tidak terbaca'), expect.stringContaining('1 item di sampah'), expect.stringMatching(/^Sederhana: Ikut, tetapi 1 isian/),
      expect.stringMatching(/^Item tidak terbaca: Tidak ikut/), expect.stringMatching(/^Item tidak terbaca: Tidak ikut/),
    ])
    expect(JSON.parse(file.content)).toMatchObject({ items: [{ name: 'Sederhana', login: { username: 'budi', password: null } }] })
  })

  it('opens an item with its own key and fields the web does not know, and never writes the key', async () => {
    const key = await vaultKey(random())
    const raw = random()
    const own = await vaultKey(raw)
    const wrapped = await encryptWith(raw, key)
    const file = await make([{ ...bare, id: 'v', type: 1, key: wrapped, name: await encryptText('Punya kunci', own), futureField: { secret: await encryptText('masa depan', own), n: 3 }, login: { uris: [{ uri: await encryptText('https://a.example', own), uriChecksum: await encryptText('x', own) }] } } as RawCipher], [], key, 'json')
    expect(JSON.parse(file.content)).toMatchObject({ items: [{ name: 'Punya kunci', futureField: { secret: 'masa depan', n: 3 }, login: { uris: [{ uri: 'https://a.example' }] } }] })
    expect(file.content).not.toContain(wrapped)
    expect(file.content).not.toContain('uriChecksum')
    expect(file.missing).toEqual([])
  })
})
