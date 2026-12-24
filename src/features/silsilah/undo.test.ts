import { exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { AccessRow, ChangesPage, PersonDetail, PersonWrite, RelationshipWrite, TreeData } from './contract'
import { ORIGIN, accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin: string
let editor: string
let viewer: string
beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  editor = await accountSession(admin, 'editor')
  viewer = await accountSession(admin, 'viewer')
  const accounts = (await (await call('/api/silsilah/access', { cookie: admin })).json<{ accounts: AccessRow[] }>()).accounts
  await call(`/api/silsilah/access/${accounts.find((row) => row.username === 'editor')!.userId}`, { method: 'PATCH', cookie: admin, body: { canEdit: true } })
})

const send = (cookie: string, method: string, path: string, body?: unknown) => call(`/api/silsilah${path}`, { method, cookie, body })
const person = async (cookie: string, body: Record<string, unknown>, relations?: unknown[]) => (await (await send(cookie, 'POST', '/people', { ...body, relations })).json<PersonWrite>())
const tree = async () => (await send(admin, 'GET', '/tree')).json<TreeData>()
const detail = async (id: string) => (await send(admin, 'GET', `/people/${id}`)).json<PersonDetail>()
const undo = (cookie: string) => send(cookie, 'POST', '/undo')

describe('undo', () => {
  it('takes back a person made with its relationships in one step', async () => {
    const { person: child } = await person(admin, { displayName: 'Anak' })
    const before = await tree()
    await person(admin, { displayName: 'Bapak' }, [{ ofPersonId: child.id, role: 'father' }])
    expect((await tree()).relationships).toHaveLength(1)
    const response = await undo(admin)
    expect(response.status).toBe(200)
    const after = await tree()
    expect(after.people).toEqual(before.people)
    expect(after.relationships).toEqual([])
    expect(after.revision).toBeGreaterThan(before.revision)
  })

  it('restores the fields that an update changed', async () => {
    const { person: a } = await person(admin, { displayName: 'A', city: 'Solo', birthDate: '1990-01-01' })
    await send(admin, 'PATCH', `/people/${a.id}`, { version: a.version, city: 'Medan', birthDate: null })
    expect((await undo(admin)).status).toBe(200)
    expect((await detail(a.id)).person).toMatchObject({ city: 'Solo', birthDate: '1990-01-01' })
  })

  it('brings a deleted person back with the relationships whose other end still exists', async () => {
    const { person: child } = await person(admin, { displayName: 'Anak' })
    const { person: father } = await person(admin, { displayName: 'Bapak' }, [{ ofPersonId: child.id, role: 'father' }])
    await send(admin, 'DELETE', `/people/${father.id}?version=${father.version}`)
    expect((await tree()).people.map((p) => p.id)).toEqual([child.id])
    expect((await undo(admin)).status).toBe(200)
    const after = await tree()
    expect(after.people.map((p) => p.displayName).sort()).toEqual(['Anak', 'Bapak'])
    expect(after.relationships).toHaveLength(1)
  })

  it('takes back a relationship change and a relationship delete', async () => {
    const { person: a } = await person(admin, { displayName: 'A' })
    const { person: b } = await person(admin, { displayName: 'B' })
    const { relationship } = await (await send(admin, 'POST', '/relationships', { personId: a.id, relativeId: b.id, role: 'wife', marriageDate: '2000-01-01' })).json<RelationshipWrite>()
    await send(admin, 'PATCH', `/relationships/${relationship.id}`, { version: relationship.version, subtype: 'formerSpouse', divorceDate: '2010-01-01' })
    expect((await undo(admin)).status).toBe(200)
    expect((await tree()).relationships[0]).toMatchObject({ subtype: 'spouse', marriageDate: '2000-01-01' })
    expect((await tree()).relationships[0]!.divorceDate).toBeUndefined()
    const current = (await tree()).relationships[0]!
    await send(admin, 'DELETE', `/relationships/${current.id}?version=${current.version}`)
    expect((await tree()).relationships).toEqual([])
    expect((await undo(admin)).status).toBe(200)
    expect((await tree()).relationships).toHaveLength(1)
  })

  it('goes back one action at a time', async () => {
    await person(admin, { displayName: 'Satu' })
    await person(admin, { displayName: 'Dua' })
    await undo(admin)
    expect((await tree()).people.map((p) => p.displayName)).toEqual(['Satu'])
    await undo(admin)
    expect((await tree()).people).toEqual([])
    expect((await undo(admin)).status).toBe(404)
  })

  it('is refused, with nothing changed, when someone changed the same record since', async () => {
    const { person: a } = await person(editor, { displayName: 'A' })
    await send(admin, 'PATCH', `/people/${a.id}`, { version: a.version, city: 'Solo' })
    const before = await tree()
    const response = await undo(editor)
    expect(response.status).toBe(409)
    expect((await response.json<{ error: string }>()).error).toContain('sudah diubah')
    expect((await tree()).people).toEqual(before.people)
  })

  it('undoes nothing of another account, and refuses a viewer', async () => {
    await person(admin, { displayName: 'Milik admin' })
    expect((await undo(editor)).status).toBe(404)
    expect((await undo(viewer)).status).toBe(403)
    expect((await tree()).people).toHaveLength(1)
  })

  it('does not undo a photo change, and keeps the history line of an undo out of the way', async () => {
    const { person: a } = await person(admin, { displayName: 'A' })
    const form = new FormData()
    form.set('file', new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 3])], 'f.png'))
    await exports.default.fetch(new Request(`${ORIGIN}/api/silsilah/people/${a.id}/photo`, { method: 'POST', headers: { Origin: ORIGIN, Cookie: admin }, body: form }))
    const response = await undo(admin)
    expect(response.status).toBe(409)
    expect((await response.json<{ error: string }>()).error).toContain('tidak bisa diurungkan')
  })

  it('marks the undone lines and records the undo', async () => {
    await person(admin, { displayName: 'A' })
    await undo(admin)
    const page = await (await send(admin, 'GET', '/changes')).json<ChangesPage>()
    expect(page.changes.map((change) => [change.summary.slice(0, 12), change.undone])).toEqual([['Mengurungkan', true], ['Menambah A.', true]])
  })

  it('cannot take back an import', async () => {
    await send(admin, 'POST', '/import', { importId: 'impor-0001-abcdef', mode: 'fill', total: { people: 1, relationships: 0 }, people: [{ id: 'x1', displayName: 'X', gender: 'unspecified', birthDatePrecision: 'exact', notes: '' }], last: true })
    expect((await undo(admin)).status).toBe(409)
    expect((await tree()).people).toHaveLength(1)
  })
})
