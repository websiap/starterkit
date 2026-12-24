import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { runInDurableObject } from 'cloudflare:test'
import type { AccessRow, ChangesPage, ImportDone, ImportStaged, PersonWrite, TreeData } from './contract'
import { exportArchive, readImportFile, type TreeSnapshot } from './app/transfer/adapters'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin: string
let editor: string
beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  editor = await accountSession(admin, 'editor')
  const accounts = (await (await call('/api/silsilah/access', { cookie: admin })).json<{ accounts: AccessRow[] }>()).accounts
  await call(`/api/silsilah/access/${accounts.find((row) => row.username === 'editor')!.userId}`, { method: 'PATCH', cookie: admin, body: { canEdit: true } })
})

const send = (cookie: string, method: string, path: string, body?: unknown) => call(`/api/silsilah${path}`, { method, cookie, body })
const tree = async () => (await send(admin, 'GET', '/tree')).json<TreeData>()
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))
const staged = () => sqlOf((sql) => sql.exec<{ n: number }>('SELECT (SELECT count(*) FROM silsilah_import_people) + (SELECT count(*) FROM silsilah_import_relationships) AS n').one().n)

const photos = () => sqlOf((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM silsilah_photos').one().n)

const person = (id: string, displayName: string, extra: Record<string, unknown> = {}) => ({ id, displayName, gender: 'unspecified', birthDatePrecision: 'exact', notes: '', ...extra })
const parent = (id: string, from: string, to: string) => ({ id, fromPersonId: from, toPersonId: to, kind: 'parent', subtype: 'biologicalParent' })
const IMPORT_ID = 'impor-0001-abcdef'
// The page says how large the whole file is; here the first piece is the file unless a test says otherwise.
const size = (body: Record<string, unknown>) => ({ people: (body.people as unknown[] | undefined)?.length ?? 0, relationships: (body.relationships as unknown[] | undefined)?.length ?? 0 })
const chunk = (body: Record<string, unknown>, cookie = admin, importId = IMPORT_ID) => send(cookie, 'POST', '/import', { importId, mode: 'fill', total: size(body), ...body })

describe('import access', () => {
  it('is for admins only', async () => {
    expect((await chunk({ people: [person('a', 'A')], last: true }, editor)).status).toBe(403)
    expect((await call('/api/silsilah/import', { method: 'POST', body: {} })).status).toBe(401)
    expect((await tree()).people).toEqual([])
  })

  it('refuses a body that is not an import', async () => {
    expect((await send(admin, 'POST', '/import', { importId: 'x', mode: 'fill' })).status).toBe(400)
    expect((await send(admin, 'POST', '/import', { importId: IMPORT_ID, mode: 'tukar' })).status).toBe(400)
    expect((await chunk({ people: 'x' })).status).toBe(400)
  })
})

describe('import into an empty tree', () => {
  it('stages chunks, then commits them in one write with one revision and one history line', async () => {
    const first = await chunk({ people: [person('p1', 'Slamet'), person('p2', 'Siti')] })
    expect(first.status).toBe(200)
    expect((await first.json<ImportStaged>()).staged).toEqual({ people: 2, relationships: 0 })
    expect((await tree()).people).toEqual([]) // nothing in the tree yet
    const last = await chunk({ people: [person('p3', 'Budi', { birthDate: '1966-01-15' })], relationships: [parent('r1', 'p1', 'p3'), parent('r2', 'p2', 'p3')], last: true })
    expect(last.status).toBe(200)
    expect((await last.json<ImportDone>()).imported).toEqual({ people: 3, relationships: 2 })
    const after = await tree()
    expect(after.revision).toBe(1)
    expect(after.people.map((p) => p.displayName).sort()).toEqual(['Budi', 'Siti', 'Slamet'])
    expect(after.relationships).toHaveLength(2)
    expect(await staged()).toBe(0)
    const history = await (await send(admin, 'GET', '/changes')).json<ChangesPage>()
    expect(history.changes).toHaveLength(1)
    expect(history.changes[0]).toMatchObject({ action: 'import', entity: 'tree', summary: 'Mengimpor 3 orang dan 2 hubungan.' })
  })

  it('changes nothing when the import is cut off, and a new import drops the old staging', async () => {
    await chunk({ people: [person('p1', 'A'), person('p2', 'B')] })
    expect(await staged()).toBe(2)
    expect((await tree()).people).toEqual([])
    expect((await tree()).revision).toBe(0)
    const again = await chunk({ people: [person('q1', 'C')], last: true }, admin, 'impor-0002-abcdef')
    expect(again.status).toBe(200)
    expect((await tree()).people.map((p) => p.id)).toEqual(['q1'])
  })

  it('refuses a filled tree in fill mode', async () => {
    await send(admin, 'POST', '/people', { displayName: 'Sudah ada' })
    const response = await chunk({ people: [person('p1', 'A')], last: true })
    expect(response.status).toBe(400)
    expect((await tree()).people.map((p) => p.displayName)).toEqual(['Sudah ada'])
    expect(await staged()).toBe(0)
  })
})

describe('what an import refuses, leaving the tree as it was', () => {
  const refused = async (body: Record<string, unknown>, message?: RegExp) => {
    const response = await chunk(body)
    expect(response.status).toBe(400)
    if (message) expect((await response.json<{ error: string }>()).error).toMatch(message)
    expect((await tree()).people).toEqual([])
    expect(await staged()).toBe(0)
  }

  it('bad person data', async () => {
    await refused({ people: [person('p1', 'A'), person('p2', '')], last: true })
    await refused({ people: [person('p1', 'A', { birthDate: '2023-02-30' })], last: true })
    await refused({ people: [person('p1', 'A', { birthDate: '2000-01-01', deathDate: '1990-01-01' })], last: true })
    await refused({ people: [person('bad id!', 'A')], last: true })
  })

  it('the same id twice', async () => {
    await refused({ people: [person('p1', 'A'), person('p1', 'B')], last: true }, /dua kali/)
  })

  it('a relationship to nobody, to oneself, a duplicate, or with the wrong subtype', async () => {
    await refused({ people: [person('p1', 'A')], relationships: [parent('r1', 'p1', 'hilang')], last: true }, /tidak ada/)
    await refused({ people: [person('p1', 'A')], relationships: [parent('r1', 'p1', 'p1')], last: true })
    await refused({ people: [person('p1', 'A'), person('p2', 'B')], relationships: [{ id: 'r1', fromPersonId: 'p1', toPersonId: 'p2', kind: 'sibling', subtype: 'sibling' }, { id: 'r2', fromPersonId: 'p2', toPersonId: 'p1', kind: 'sibling', subtype: 'halfSibling' }], last: true }, /sudah ada/)
    await refused({ people: [person('p1', 'A'), person('p2', 'B')], relationships: [{ id: 'r1', fromPersonId: 'p1', toPersonId: 'p2', kind: 'parent', subtype: 'spouse' }], last: true })
    await refused({ people: [person('p1', 'A'), person('p2', 'B')], relationships: [{ id: 'r1', fromPersonId: 'p1', toPersonId: 'p2', kind: 'sibling', subtype: 'sibling', marriageDate: '2000-01-01' }], last: true })
  })

  it('a person who is their own ancestor', async () => {
    await refused({ people: [person('a', 'A'), person('b', 'B'), person('c', 'C')], relationships: [parent('r1', 'a', 'b'), parent('r2', 'b', 'c'), parent('r3', 'c', 'a')], last: true }, /keturunannya sendiri/)
  })

  it('an empty file, and a chunk over the limit', async () => {
    await refused({ people: [], last: true }, /tidak berisi orang/)
    const many = Array.from({ length: 501 }, (_, index) => person(`p${index}`, `Orang ${index}`))
    const response = await chunk({ people: many })
    expect(response.status).toBe(400)
  })

  const started = () => sqlOf((sql) => sql.exec<{ n: number }>('SELECT count(*) AS n FROM silsilah_import_state').one().n)

  it('a file over the limit, before anything is written', async () => {
    for (const total of [{ people: 3_001, relationships: 0 }, { people: 10, relationships: 6_001 }]) {
      await refused({ people: [person('p1', 'A')], total }, /paling banyak 3\.000 orang dan 6\.000 hubungan/)
      expect(await started()).toBe(0)
    }
  })

  it('a first piece that does not say how large the file is', async () => {
    await refused({ people: [person('p1', 'A')], total: undefined })
    expect(await started()).toBe(0)
  })

  it('a file that holds more than it announced', async () => {
    const batch = (from: number) => Array.from({ length: 500 }, (_, index) => person(`p${from + index}`, `Orang ${from + index}`))
    for (let from = 0; from < 3_000; from += 500) expect((await chunk({ people: batch(from), total: { people: 3_000, relationships: 0 } })).status).toBe(200)
    await refused({ people: [person('lebih', 'Kelebihan')], total: { people: 3_000, relationships: 0 } }, /3\.001 orang/)
  }, 60_000)
})

describe('replacing the tree', () => {
  async function seed() {
    const a = (await (await send(admin, 'POST', '/people', { displayName: 'Lama Satu' })).json<PersonWrite>()).person
    await send(admin, 'POST', '/people', { displayName: 'Lama Dua', relations: [{ ofPersonId: a.id, role: 'father' }] })
    const editorId = (await (await send(admin, 'GET', '/access')).json<{ accounts: AccessRow[] }>()).accounts.find((row) => row.username === 'editor')!.userId
    await send(admin, 'PATCH', `/access/${editorId}`, { personId: a.id })
    return { a, editorId }
  }

  it('needs the exact title typed in', async () => {
    await seed()
    expect((await chunk({ mode: 'replace', people: [person('n1', 'Baru')], last: true })).status).toBe(400)
    expect((await chunk({ mode: 'replace', people: [person('n1', 'Baru')], last: true, confirmTitle: 'Judul salah' })).status).toBe(400)
    expect((await tree()).people.map((p) => p.displayName).sort()).toEqual(['Lama Dua', 'Lama Satu'])
  })

  it('swaps the records, keeps accounts and access, and unlinks people that are gone', async () => {
    const { editorId } = await seed()
    const done = await chunk({ mode: 'replace', people: [person('n1', 'Baru Satu'), person('n2', 'Baru Dua')], relationships: [parent('r1', 'n1', 'n2')], last: true, confirmTitle: 'Silsilah Keluarga' })
    expect(done.status).toBe(200)
    const after = await tree()
    expect(after.people.map((p) => p.displayName).sort()).toEqual(['Baru Dua', 'Baru Satu'])
    expect(after.relationships).toHaveLength(1)
    const accounts = (await (await send(admin, 'GET', '/access')).json<{ accounts: AccessRow[] }>()).accounts
    expect(accounts.map((row) => [row.username, row.canEdit])).toEqual([['editor', true], ['owner', true]])
    expect(accounts.find((row) => row.userId === editorId)!.personId).toBeNull()
    expect((await send(editor, 'POST', '/people', { displayName: 'Editor masih bisa' })).status).toBe(201)
    const history = await (await send(admin, 'GET', '/changes?action=import')).json<ChangesPage>()
    expect(history.changes[0]!.summary).toContain('mengganti silsilah')
  })

  it('keeps "this is me" for a person who is in the file', async () => {
    const { a, editorId } = await seed()
    await chunk({ mode: 'replace', people: [person(a.id, 'Lama Satu'), person('n2', 'Baru Dua')], last: true, confirmTitle: 'Silsilah Keluarga' })
    const accounts = (await (await send(admin, 'GET', '/access')).json<{ accounts: AccessRow[] }>()).accounts
    expect(accounts.find((row) => row.userId === editorId)!.personId).toBe(a.id)
  })

  it('drops the photos that nobody uses any more', async () => {
    const a = (await (await send(admin, 'POST', '/people', { displayName: 'Berfoto' })).json<PersonWrite>()).person
    const form = new FormData()
    form.set('file', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7])], 'f.png'))
    const { exports } = await import('cloudflare:workers')
    await exports.default.fetch(new Request(`http://example.com/api/silsilah/people/${a.id}/photo`, { method: 'POST', headers: { Origin: 'http://example.com', Cookie: admin }, body: form }))
    expect(await photos()).toBe(1)
    await chunk({ mode: 'replace', people: [person('n1', 'Baru')], last: true, confirmTitle: 'Silsilah Keluarga' })
    expect(await photos()).toBe(0)
  })
})

describe('round trip: .heritg export, then import', () => {
  const snapshot: TreeSnapshot = {
    title: 'Keluarga Uji',
    people: [
      { id: 'p1', displayName: 'Slamet', gender: 'male', createdAt: '2026-01-01T00:00:00.000Z', birthDate: '1940-03-12', birthDatePrecision: 'exact', notes: 'Catatan', addressLine: 'Jl. Mawar 1', city: 'Solo', province: 'Jawa Tengah', country: 'Indonesia', postalCode: '57111' },
      { id: 'p2', displayName: 'Siti', gender: 'female', createdAt: '2026-01-02T00:00:00.000Z', birthDate: '1944-07-01', birthDatePrecision: 'month', notes: '', addressLine: '', city: '', province: '', country: '', postalCode: '' },
      { id: 'p3', displayName: 'Budi', gender: 'male', createdAt: '2026-01-03T00:00:00.000Z', birthDate: '1966-01-15', deathDate: '2020-02-02', birthDatePrecision: 'exact', birthOrderOverride: 2, notes: '', addressLine: '', city: '', province: '', country: '', postalCode: '' },
    ],
    relationships: [
      { id: 'r1', fromPersonId: 'p1', toPersonId: 'p2', kind: 'partner', subtype: 'formerSpouse', createdAt: '2026-01-01T00:00:00.000Z', marriageDate: '1962-05-20', divorceDate: '1980-01-01' },
      { id: 'r2', fromPersonId: 'p1', toPersonId: 'p3', kind: 'parent', subtype: 'biologicalParent', createdAt: '2026-01-01T00:00:00.000Z' },
      { id: 'r3', fromPersonId: 'p2', toPersonId: 'p3', kind: 'parent', subtype: 'adoptiveParent', createdAt: '2026-01-01T00:00:00.000Z' },
    ],
  }

  it('gives the same records back', async () => {
    const imported = await readImportFile(await exportArchive(snapshot, 'kata-sandi'), 'kata-sandi')
    const done = await chunk({ people: imported.people, relationships: imported.relationships, last: true })
    expect(done.status).toBe(200)
    const after = await tree()
    const detail = (name: string) => after.people.find((p) => p.displayName === name)!
    expect(detail('Slamet')).toMatchObject({ birthDate: '1940-03-12', city: 'Solo', province: 'Jawa Tengah', gender: 'male' })
    expect(detail('Siti')).toMatchObject({ birthDatePrecision: 'month' })
    expect(detail('Budi')).toMatchObject({ deathDate: '2020-02-02', isDeceased: true, birthOrderOverride: 2 })
    const names = new Map(after.people.map((p) => [p.id, p.displayName]))
    expect(after.relationships.map((r) => `${r.kind}:${r.subtype}:${names.get(r.fromPersonId)}>${names.get(r.toPersonId)}:${r.marriageDate ?? ''}:${r.divorceDate ?? ''}`).sort()).toEqual([
      'parent:adoptiveParent:Siti>Budi::', 'parent:biologicalParent:Slamet>Budi::', 'partner:formerSpouse:Slamet>Siti:1962-05-20:1980-01-01',
    ])
    const full = await (await send(admin, 'GET', `/people/${detail('Slamet').id}`)).json<{ person: { notes: string; addressLine: string; postalCode: string } }>()
    expect(full.person).toMatchObject({ notes: 'Catatan', addressLine: 'Jl. Mawar 1', postalCode: '57111' })
  })
})
