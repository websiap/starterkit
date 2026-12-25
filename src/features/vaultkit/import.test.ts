import { describe, expect, it } from 'vitest'
import { MAX_ITEM_BYTES, MAX_ITEMS } from './contract'
import { enc, owner, query, two, type Vault } from './testing'

// An import at the server: from the web page and from Bitwarden clients. One write, all or nothing.

const item = (n: number, extra: Record<string, unknown> = {}) => ({ type: 1, name: enc(n), login: { username: enc(n + 1) }, ...extra })
const FILE = { folders: [{ name: enc('kerja') }, { name: enc('rumah') }], ciphers: [item(10), item(20), item(30)], folderRelationships: [{ key: 0, value: 1 }, { key: 2, value: 0 }] }

const ways: [string, (vault: Vault, body: unknown) => Promise<Response>][] = [
  ['the web', (vault, body) => vault.importFile(body)],
  ['a Bitwarden client', (vault, body) => vault.api('/ciphers/import', 'POST', body)],
]

describe.each(ways)('import from %s', (_, send) => {
  it('adds every folder and item with their links, under new ids', async () => {
    const vault = await owner()
    await vault.web('/ciphers', 'POST', item(1))
    expect((await send(vault, { ...FILE, ciphers: [item(10, { id: 'from-the-file' }), item(20), item(30)] })).status).toBe(200)
    const { ciphers, folders } = await vault.contents()
    expect(ciphers).toHaveLength(4)
    const folderOf = (n: number) => folders.find(folder => folder.id === ciphers.find(cipher => cipher.name === enc(n))!.folderId)?.name
    expect([folderOf(10), folderOf(20), folderOf(30)]).toEqual([enc('rumah'), undefined, enc('kerja')])
    expect(ciphers.map(cipher => cipher.id)).not.toContain('from-the-file')
  })

  it('changes nothing when one part is wrong', async () => {
    const vault = await owner()
    const before = await vault.contents()
    for (const body of [
      { ...FILE, ciphers: [item(10), item(20, { name: 'terbaca' }), item(30)] },
      { ...FILE, ciphers: [item(10), item(20), { type: 1 }] },
      { ...FILE, ciphers: [item(10), item(20), item(30, { notes: 'x'.repeat(MAX_ITEM_BYTES) })] },
      { ...FILE, folders: [{ name: 'terbaca' }, { name: enc(2) }] },
      { ...FILE, folderRelationships: [{ key: 3, value: 0 }] },
      { ...FILE, folderRelationships: [{ key: 0, value: 2 }] },
      { ...FILE, ciphers: 'x' }, 'bukan json',
    ]) {
      const response = await send(vault, body)
      expect(response.status).toBe(400)
      expect(await response.text()).not.toContain('terbaca')
    }
    expect(await vault.contents()).toEqual(before)
  })

  it('refuses all of it when the vault would be too full', async () => {
    const vault = await owner()
    const many = Array.from({ length: MAX_ITEMS - 1 }, () => ({ type: 2, name: enc(1) }))
    expect((await send(vault, { ciphers: many, folders: [], folderRelationships: [] })).status).toBe(200)
    const full = await send(vault, { ciphers: [item(1), item(2)], folders: [{ name: enc(1) }], folderRelationships: [] })
    expect(full.status).toBeGreaterThanOrEqual(400)
    expect(await full.text()).toContain('Brankas penuh')
    expect(await query('SELECT (SELECT count(*) FROM vaultkit_ciphers) AS items, (SELECT count(*) FROM vaultkit_folders) AS folders')).toEqual([{ items: MAX_ITEMS - 1, folders: 0 }])
    expect((await send(vault, { ciphers: [item(1)], folders: [], folderRelationships: [] })).status).toBe(200)
    expect((await vault.web('/ciphers', 'POST', item(3))).status).toBe(409)
    expect((await vault.api('/ciphers', 'POST', item(3))).status).toBe(400)
  })

  it('never links an item to a folder of another account', async () => {
    const { mine, other } = await two()
    const theirs = await (await other.web('/folders', 'POST', { name: enc(1) })).json<{ id: string }>()
    const own = await (await mine.web('/folders', 'POST', { name: enc(2) })).json<{ id: string }>()
    expect((await send(mine, { ciphers: [item(1, { folderId: theirs.id }), item(2, { folderId: own.id })], folders: [], folderRelationships: [] })).status).toBe(200)
    const { ciphers } = await mine.contents()
    expect(ciphers.map(cipher => [cipher.name, cipher.folderId])).toEqual(expect.arrayContaining([[enc(1), null], [enc(2), own.id]]))
    expect((await other.contents()).ciphers).toEqual([])
  })
})

describe('import limits', () => {
  it('refuses a page that opened the vault under another stamp', async () => {
    const vault = await owner()
    for (const stamp of ['', 'old']) {
      const response = await vault.importFile(FILE, stamp)
      expect(response.status).toBe(409)
      expect(await response.json()).toMatchObject({ relock: true })
    }
    expect((await vault.contents()).ciphers).toEqual([])
  })

  it('answers a body that is too large in the shape clients read, and takes one over the starter\'s 1 MB', async () => {
    const vault = await owner()
    const notes = `2.${'A'.repeat(24)}|${'A'.repeat(90_000)}|${'A'.repeat(44)}`
    expect((await vault.api('/ciphers/import', 'POST', { ciphers: Array.from({ length: 30 }, (_, n) => item(n, { notes })), folders: [], folderRelationships: [] })).status).toBe(200)
    const large = await vault.api('/ciphers', 'POST', item(1, { fields: Array.from({ length: 7 }, () => ({ value: notes })) }))
    expect(large.status).toBe(413)
    expect(await large.json()).toMatchObject({ message: expect.any(String), object: 'error', ErrorModel: { Message: expect.any(String) } })
  })

  // The Free Plan allows 100,000 rows written per day; SPEC names this number.
  it('writes about 3,031 rows for 1,000 items in 10 folders', async () => {
    const vault = await owner()
    const { runInDurableObject } = await import('cloudflare:test')
    const { env } = await import('cloudflare:workers')
    const { database } = await import('@/server/db')
    const { importVault } = await import('./server')
    const account = (await query<{ id: string }>('SELECT id FROM vaultkit_accounts'))[0]!.id
    expect((await vault.contents()).ciphers).toEqual([])
    const written = await runInDurableObject(database(env), (_db, { storage }) => {
      let rows = 0
      const sql = { exec: (statement: string, ...values: SqlStorageValue[]) => { const cursor = storage.sql.exec(statement, ...values); const all = cursor.toArray(); rows += cursor.rowsWritten; return { toArray: () => all, one: () => all[0] } } } as unknown as SqlStorage
      importVault({ sql, transactionSync: run => storage.transactionSync(run) }, account, {
        folders: Array.from({ length: 10 }, (_, n) => enc(n)), ciphers: Array.from({ length: 1000 }, (_, n) => ({ folder: n % 10, folderId: null, data: JSON.stringify(item(n)) })),
      })
      return rows
    })
    expect(written).toBeGreaterThan(3000)
    expect(written).toBeLessThanOrEqual(3040)
  })
})
