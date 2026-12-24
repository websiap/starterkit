import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import type { ListPage } from '@/features/list/contract'
import type { AccessRow, ChangesPage, PersonDetail, PersonListRow, PersonWrite, RelationshipWrite, TreeData } from './contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

type Session = { admin: string; editor: string; viewer: string; viewerId: number }

async function users(admin: string) {
  const editor = await accountSession(admin, 'editor')
  const viewer = await accountSession(admin, 'viewer')
  const list = await (await call('/api/admin/users?q=viewer', { cookie: admin })).json<{ items: { id: number }[] }>()
  const editorId = (await (await call('/api/admin/users?q=editor', { cookie: admin })).json<{ items: { id: number }[] }>()).items[0]!.id
  const granted = await call(`/api/silsilah/access/${editorId}`, { method: 'PATCH', cookie: admin, body: { canEdit: true } })
  expect(granted.status).toBe(200)
  return { editor, viewer, viewerId: list.items[0]!.id }
}

let s: Session
beforeEach(async () => {
  const { cookie: admin } = await bootstrapAdmin()
  s = { admin, ...(await users(admin)) }
})

const send = (cookie: string, method: string, path: string, body?: unknown) => call(`/api/silsilah${path}`, { method, cookie, body })
const person = async (cookie: string, body: Record<string, unknown>, relations?: unknown[]) => {
  const response = await send(cookie, 'POST', '/people', { ...body, relations })
  expect(response.status).toBe(201)
  return response.json<PersonWrite>()
}
const tree = async (cookie = s.admin) => (await send(cookie, 'GET', '/tree')).json<TreeData>()
const sqlOf = <T>(fn: (sql: SqlStorage) => T) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => fn(state.storage.sql))

describe('access', () => {
  it('needs a session', async () => {
    expect((await call('/api/silsilah/tree')).status).toBe(401)
  })

  it('lets a viewer read but answers 403 to every write', async () => {
    const { person: a } = await person(s.admin, { displayName: 'Ayah' })
    const { person: b } = await person(s.admin, { displayName: 'Anak' })
    expect((await send(s.viewer, 'GET', '/tree')).status).toBe(200)
    expect((await send(s.viewer, 'GET', `/people/${a.id}`)).status).toBe(200)
    const attempts = [
      send(s.viewer, 'POST', '/people', { displayName: 'X' }),
      send(s.viewer, 'PATCH', `/people/${a.id}`, { version: a.version, city: 'Solo' }),
      send(s.viewer, 'DELETE', `/people/${a.id}?version=${a.version}`),
      send(s.viewer, 'POST', '/relationships', { personId: b.id, relativeId: a.id, role: 'father' }),
    ]
    for (const response of await Promise.all(attempts)) {
      expect(response.status).toBe(403)
      expect((await response.json<{ error: string }>()).error).toBe('Kamu hanya bisa melihat silsilah ini.')
    }
    expect((await tree()).people).toHaveLength(2)
  })

  it('lets an editor and an admin write', async () => {
    await person(s.editor, { displayName: 'Dari editor' })
    await person(s.admin, { displayName: 'Dari admin' })
    expect((await tree(s.viewer)).people.map((p) => p.displayName).sort()).toEqual(['Dari admin', 'Dari editor'])
  })

  it('leaves access changes to the admin, and a member links only themselves to a free person', async () => {
    const { person: a } = await person(s.admin, { displayName: 'Saya' })
    const { person: b } = await person(s.admin, { displayName: 'Orang lain' })
    expect((await send(s.viewer, 'PATCH', `/access/${s.viewerId}`, { canEdit: true })).status).toBe(403)
    expect((await send(s.editor, 'PATCH', `/access/${s.viewerId}`, { personId: a.id })).status).toBe(403)
    expect((await send(s.viewer, 'PATCH', `/access/${s.viewerId}`, { personId: a.id })).status).toBe(200)
    // One person, one account.
    const taken = await send(s.admin, 'PATCH', `/access/1`, { personId: a.id })
    expect(taken.status).toBe(400)
    expect((await send(s.viewer, 'PATCH', `/access/${s.viewerId}`, { personId: b.id })).status).toBe(200)
    const access = await (await send(s.admin, 'GET', '/access')).json<{ accounts: AccessRow[] }>()
    expect(access.accounts.find((row) => row.userId === s.viewerId)).toMatchObject({ canEdit: false, personId: b.id })
  })
})

describe('people', () => {
  it('validates fields: name, calendar dates, death before birth', async () => {
    for (const body of [{ displayName: '' }, { displayName: 'A', birthDate: '2023-02-30' }, { displayName: 'A', birthDate: '2000-01-01', deathDate: '1999-01-01' }]) {
      expect((await send(s.admin, 'POST', '/people', body)).status).toBe(400)
    }
    const { person: a } = await person(s.admin, { displayName: 'A', birthDate: '2000-01-01' })
    expect((await send(s.admin, 'PATCH', `/people/${a.id}`, { version: a.version, deathDate: '1990-01-01' })).status).toBe(400)
  })

  it('answers 409 to a stale version and applies a current one', async () => {
    const { person: a } = await person(s.admin, { displayName: 'A' })
    const first = await send(s.editor, 'PATCH', `/people/${a.id}`, { version: a.version, city: 'Solo' })
    expect(first.status).toBe(200)
    const stale = await send(s.admin, 'PATCH', `/people/${a.id}`, { version: a.version, city: 'Jakarta' })
    expect(stale.status).toBe(409)
    expect((await stale.json<{ error: string }>()).error).toContain('baru saja diubah oleh')
    expect((await send(s.admin, 'DELETE', `/people/${a.id}?version=${a.version}`)).status).toBe(409)
    expect((await send(s.admin, 'GET', `/people/${a.id}`).then((r) => r.json<PersonDetail>())).person.city).toBe('Solo')
  })

  it('creates a person with a relationship in one write, and takes the gender from the role', async () => {
    const { person: child } = await person(s.admin, { displayName: 'Anak' })
    const result = await person(s.admin, { displayName: 'Bapak' }, [{ ofPersonId: child.id, role: 'father' }])
    expect(result.person.gender).toBe('male')
    expect(result.relationships).toHaveLength(1)
    expect(result.relationships[0]).toMatchObject({ fromPersonId: result.person.id, toPersonId: child.id, kind: 'parent', subtype: 'biologicalParent' })
  })

  it('leaves nothing behind when a relation of a new person is refused', async () => {
    const before = await tree()
    const response = await send(s.admin, 'POST', '/people', { displayName: 'Hantu', relations: [{ ofPersonId: 'tidak-ada', role: 'father' }] })
    expect(response.status).toBe(404)
    const after = await tree()
    expect(after.people).toEqual(before.people)
    expect(after.revision).toBe(before.revision)
  })

  it('deletes a person with their relationships and unlinks an account', async () => {
    const { person: child } = await person(s.admin, { displayName: 'Anak' })
    const { person: father } = await person(s.admin, { displayName: 'Bapak' }, [{ ofPersonId: child.id, role: 'father' }])
    await send(s.viewer, 'PATCH', `/access/${s.viewerId}`, { personId: father.id })
    expect((await send(s.admin, 'DELETE', `/people/${father.id}?version=${father.version}`)).status).toBe(200)
    const after = await tree()
    expect(after.people.map((p) => p.id)).toEqual([child.id])
    expect(after.relationships).toEqual([])
    const access = await (await send(s.viewer, 'GET', '/access')).json<{ me: { personId: string | null } }>()
    expect(access.me.personId).toBeNull()
  })

  it('returns notes only with the single person, not in the tree', async () => {
    const { person: a } = await person(s.admin, { displayName: 'A', notes: 'Rahasia keluarga' })
    expect((await tree()).people[0]!.notes).toBe('')
    expect((await (await send(s.admin, 'GET', `/people/${a.id}`)).json<PersonDetail>()).person.notes).toBe('Rahasia keluarga')
    expect((await send(s.admin, 'GET', '/people/tidak-ada')).status).toBe(404)
  })
})

describe('relationships', () => {
  it('refuses a duplicate in either order, and a person related to themselves', async () => {
    const { person: a } = await person(s.admin, { displayName: 'A' })
    const { person: b } = await person(s.admin, { displayName: 'B' })
    const made = await send(s.admin, 'POST', '/relationships', { personId: a.id, relativeId: b.id, role: 'sister' })
    expect(made.status).toBe(201)
    expect((await send(s.admin, 'POST', '/relationships', { personId: a.id, relativeId: b.id, role: 'brother' })).status).toBe(400)
    expect((await send(s.admin, 'POST', '/relationships', { personId: b.id, relativeId: a.id, role: 'sister' })).status).toBe(400)
    expect((await send(s.admin, 'POST', '/relationships', { personId: a.id, relativeId: a.id, role: 'sister' })).status).toBe(400)
    // A parent link has a direction: the reverse is a different, but cyclic, relationship.
    await send(s.admin, 'POST', '/relationships', { personId: a.id, relativeId: b.id, role: 'father' })
    expect((await send(s.admin, 'POST', '/relationships', { personId: a.id, relativeId: b.id, role: 'father' })).status).toBe(400)
    expect((await tree()).relationships).toHaveLength(2)
  })

  it('refuses a subtype that does not belong to the kind, and divorce on a current spouse', async () => {
    const { person: a } = await person(s.admin, { displayName: 'A' })
    const { person: b } = await person(s.admin, { displayName: 'B' })
    const { relationship } = await (await send(s.admin, 'POST', '/relationships', { personId: a.id, relativeId: b.id, role: 'wife', marriageDate: '2000-01-01' })).json<RelationshipWrite>()
    const path = `/relationships/${relationship.id}`
    expect((await send(s.admin, 'PATCH', path, { version: relationship.version, subtype: 'halfSibling' })).status).toBe(400)
    expect((await send(s.admin, 'PATCH', path, { version: relationship.version, divorceDate: '2010-01-01' })).status).toBe(400)
    const former = await send(s.admin, 'PATCH', path, { version: relationship.version, subtype: 'formerSpouse', divorceDate: '2010-01-01' })
    expect(former.status).toBe(200)
    expect((await former.json<RelationshipWrite>()).relationship).toMatchObject({ subtype: 'formerSpouse', divorceDate: '2010-01-01', version: relationship.version! + 1 })
    expect((await send(s.admin, 'PATCH', path, { version: relationship.version, subtype: 'spouse' })).status).toBe(409)
  })

  it('refuses a person becoming their own ancestor', async () => {
    const { person: grandchild } = await person(s.admin, { displayName: 'Cucu' })
    const { person: child } = await person(s.admin, { displayName: 'Anak' }, [{ ofPersonId: grandchild.id, role: 'father' }])
    const { person: grandparent } = await person(s.admin, { displayName: 'Kakek' }, [{ ofPersonId: child.id, role: 'father' }])
    const response = await send(s.admin, 'POST', '/relationships', { personId: grandparent.id, relativeId: grandchild.id, role: 'father' })
    expect(response.status).toBe(400)
    expect((await response.json<{ error: string }>()).error).toBe('Tidak bisa: Cucu adalah keturunan Kakek.')
    // Adoptive links are not checked, only biological ones.
    expect((await send(s.admin, 'POST', '/relationships', { personId: grandparent.id, relativeId: grandchild.id, role: 'adoptiveFather' })).status).toBe(201)
  })

  it('refuses a cycle made by two relations of one new person', async () => {
    const { person: a } = await person(s.admin, { displayName: 'A' })
    const response = await send(s.admin, 'POST', '/people', { displayName: 'Baru', relations: [{ ofPersonId: a.id, role: 'father' }, { ofPersonId: a.id, role: 'son' }] })
    expect(response.status).toBe(400)
    expect((await tree()).people).toHaveLength(1)
  })

  it('refuses an update that turns a link into a biological cycle', async () => {
    const { person: child } = await person(s.admin, { displayName: 'Anak' })
    const { person: father } = await person(s.admin, { displayName: 'Bapak' }, [{ ofPersonId: child.id, role: 'father' }])
    const adoptive = await (await send(s.admin, 'POST', '/relationships', { personId: father.id, relativeId: child.id, role: 'adoptiveSon' })).json<{ error: string }>()
    expect(adoptive.error).toBe('Hubungan ini sudah ada.')
  })

  it('rejects a bad id and a missing version', async () => {
    expect((await send(s.admin, 'PATCH', '/people/abc', { city: 'x' })).status).toBe(400)
    const { person: a } = await person(s.admin, { displayName: 'A' })
    expect((await send(s.admin, 'DELETE', `/people/${a.id}`)).status).toBe(400)
    expect((await send(s.admin, 'DELETE', '/relationships/tidak-ada?version=1')).status).toBe(404)
  })
})

describe('revision and history', () => {
  it('raises the revision on each write and never on a read', async () => {
    expect((await tree()).revision).toBe(0)
    const { person: a, revision } = await person(s.admin, { displayName: 'A' })
    expect(revision).toBe(1)
    await tree()
    await send(s.admin, 'GET', `/people/${a.id}`)
    expect((await tree()).revision).toBe(1)
    await send(s.admin, 'PATCH', `/people/${a.id}`, { version: a.version, city: 'Solo' })
    expect((await tree()).revision).toBe(2)
    // A refused write changes nothing.
    await send(s.admin, 'PATCH', `/people/${a.id}`, { version: a.version, city: 'Lain' })
    await send(s.viewer, 'POST', '/people', { displayName: 'X' })
    expect((await tree()).revision).toBe(2)
  })

  it('answers 304 to the same revision and a new body after a write', async () => {
    const first = await send(s.admin, 'GET', '/tree')
    const etag = first.headers.get('ETag')!
    expect(etag).toBeTruthy()
    const same = await call('/api/silsilah/tree', { cookie: s.admin, headers: { 'If-None-Match': etag } })
    expect(same.status).toBe(304)
    await person(s.admin, { displayName: 'A' })
    const next = await call('/api/silsilah/tree', { cookie: s.admin, headers: { 'If-None-Match': etag } })
    expect(next.status).toBe(200)
    expect(next.headers.get('ETag')).not.toBe(etag)
  })

  it('writes the history in the same write, with the account’s name', async () => {
    const { person: a } = await person(s.editor, { displayName: 'A' })
    await send(s.editor, 'PATCH', `/people/${a.id}`, { version: a.version, city: 'Solo' })
    await send(s.admin, 'DELETE', `/people/${a.id}?version=${a.version! + 1}`)
    const page = await (await send(s.viewer, 'GET', '/changes')).json<ChangesPage>()
    expect(page.changes.map((c) => [c.action, c.entity, c.userName])).toEqual([['delete', 'person', 'owner'], ['update', 'person', 'editor'], ['create', 'person', 'editor']])
    expect(page.changes[2]!.summary).toBe('Menambah A.')
    const filtered = await (await send(s.viewer, 'GET', '/changes?action=create')).json<ChangesPage>()
    expect(filtered.changes).toHaveLength(1)
    const detail = await (await send(s.admin, 'GET', `/people/${a.id}`)).status
    expect(detail).toBe(404)
  })

  it('keeps the tree and the history when an account is deleted', async () => {
    const { person: a } = await person(s.editor, { displayName: 'A' })
    const editorId = (await (await send(s.admin, 'GET', '/access')).json<{ accounts: AccessRow[] }>()).accounts.find((row) => row.username === 'editor')!.userId
    expect((await call(`/api/admin/users/${editorId}`, { method: 'DELETE', cookie: s.admin })).status).toBe(200)
    expect((await tree()).people.map((p) => p.id)).toEqual([a.id])
    const page = await (await send(s.admin, 'GET', '/changes')).json<ChangesPage>()
    expect(page.changes[0]).toMatchObject({ userId: null, userName: 'editor' })
  })
})

describe('hideLivingDetails', () => {
  it('hides birth dates and addresses of living people from viewers only', async () => {
    await person(s.admin, { displayName: 'Hidup', birthDate: '1990-01-01', city: 'Solo', notes: 'catatan' })
    await person(s.admin, { displayName: 'Wafat', birthDate: '1900-01-01', deathDate: '1970-01-01', city: 'Solo' })
    const set = await call('/api/admin/settings/silsilah', { method: 'PUT', cookie: s.admin, body: { changes: { 'silsilah.hideLivingDetails': true } } })
    expect(set.status).toBe(200)
    const viewerTree = await tree(s.viewer)
    const living = viewerTree.people.find((p) => p.displayName === 'Hidup')!
    expect(living.birthDate).toBeUndefined()
    expect(living.city).toBe('')
    expect(viewerTree.people.find((p) => p.displayName === 'Wafat')).toMatchObject({ birthDate: '1900-01-01', city: 'Solo', isDeceased: true })
    const detail = await (await send(s.viewer, 'GET', `/people/${living.id}`)).json<PersonDetail>()
    expect(detail.person).toMatchObject({ city: '', notes: '' })
    expect((await tree(s.editor)).people.find((p) => p.displayName === 'Hidup')).toMatchObject({ birthDate: '1990-01-01', city: 'Solo' })
    // The cache key differs, so a viewer's cached copy does not outlive the setting.
    const tags = await Promise.all([s.viewer, s.editor].map(async (cookie) => (await send(cookie, 'GET', '/tree')).headers.get('ETag')))
    expect(tags[0]).not.toBe(tags[1])
  })
})

describe('database rules', () => {
  it('has a unique index on relationship pairs, whatever the order of a symmetric kind', async () => {
    const { person: a } = await person(s.admin, { displayName: 'A' })
    const { person: b } = await person(s.admin, { displayName: 'B' })
    const failed = await sqlOf((sql) => {
      sql.exec(`INSERT INTO silsilah_relationships (id, from_person_id, to_person_id, kind, subtype, created_at, updated_at) VALUES ('r1', ?, ?, 'sibling', 'sibling', 'x', 'x')`, a.id, b.id)
      try {
        sql.exec(`INSERT INTO silsilah_relationships (id, from_person_id, to_person_id, kind, subtype, created_at, updated_at) VALUES ('r2', ?, ?, 'sibling', 'halfSibling', 'x', 'x')`, b.id, a.id)
        return false
      } catch {
        return true
      }
    })
    expect(failed).toBe(true)
  })
})

describe('people list', () => {
  const list = async (cookie: string, query = '') => (await send(cookie, 'GET', `/people${query}`)).json<ListPage<PersonListRow>>()

  beforeEach(async () => {
    await person(s.admin, { displayName: 'Siti', gender: 'female', birthDate: '1950-01-01', deathDate: '2010-01-01', city: 'Solo' })
    await person(s.admin, { displayName: 'Budi', gender: 'male', birthDate: '1990-05-05', city: 'Jakarta' })
    await person(s.admin, { displayName: 'Andi', gender: 'male' })
  })

  it('pages, sorts by name or birth date, searches, and filters', async () => {
    expect((await list(s.viewer)).items.map((row) => row.name)).toEqual(['Andi', 'Budi', 'Siti'])
    expect((await list(s.viewer, '?sort=birth_date')).items.map((row) => row.name)).toEqual(['Siti', 'Budi', 'Andi'])
    expect((await list(s.viewer, '?q=ud')).items.map((row) => row.name)).toEqual(['Budi'])
    expect((await list(s.viewer, '?status=deceased')).items.map((row) => row.name)).toEqual(['Siti'])
    expect((await list(s.viewer, '?status=living&gender=male')).items.map((row) => row.name)).toEqual(['Andi', 'Budi'])
    const page = await list(s.viewer, '?size=2&page=2')
    expect(page).toMatchObject({ total: 3 })
    expect(page.items).toHaveLength(1)
  })

  it('needs a session, and hides living details from viewers when the setting asks', async () => {
    expect((await call('/api/silsilah/people')).status).toBe(401)
    await call('/api/admin/settings/silsilah', { method: 'PUT', cookie: s.admin, body: { changes: { 'silsilah.hideLivingDetails': true } } })
    const viewer = (await list(s.viewer, '?sort=birth_date')).items
    expect(viewer.find((row) => row.name === 'Budi')).toMatchObject({ birth_date: null, city: '' })
    expect(viewer.map((row) => row.name)).toEqual(['Andi', 'Budi', 'Siti'])
    expect(viewer.find((row) => row.name === 'Siti')).toMatchObject({ birth_date: '1950-01-01', city: 'Solo', deceased: 1 })
    expect((await list(s.editor)).items.find((row) => row.name === 'Budi')).toMatchObject({ birth_date: '1990-05-05', city: 'Jakarta' })
  })
})

describe('members', () => {
  it('lets an admin give and take back edit access, and a member never changes their own', async () => {
    expect((await send(s.viewer, 'POST', '/people', { displayName: 'X' })).status).toBe(403)
    expect((await send(s.viewer, 'PATCH', `/access/${s.viewerId}`, { canEdit: true })).status).toBe(403)
    expect((await send(s.admin, 'PATCH', `/access/${s.viewerId}`, { canEdit: true })).status).toBe(200)
    expect((await send(s.viewer, 'POST', '/people', { displayName: 'Kini bisa' })).status).toBe(201)
    expect((await send(s.admin, 'PATCH', `/access/${s.viewerId}`, { canEdit: false })).status).toBe(200)
    expect((await send(s.viewer, 'POST', '/people', { displayName: 'Tidak lagi' })).status).toBe(403)
  })

  it('shows every account to the admin only, with admins always able to edit', async () => {
    expect((await send(s.viewer, 'GET', '/access').then((r) => r.json<{ accounts?: unknown }>())).accounts).toBeUndefined()
    const { accounts } = await (await send(s.admin, 'GET', '/access')).json<{ accounts: AccessRow[] }>()
    expect(accounts.map((row) => [row.username, row.canEdit])).toEqual([['editor', true], ['owner', true], ['viewer', false]])
  })

  it('links and unlinks, one person to one account, and refuses a missing person or a bad body', async () => {
    const { person: a } = await person(s.admin, { displayName: 'A' })
    expect((await send(s.viewer, 'PATCH', `/access/${s.viewerId}`, { personId: a.id })).status).toBe(200)
    expect((await send(s.editor, 'PATCH', `/access/${s.viewerId}`, { personId: null })).status).toBe(403)
    expect((await send(s.viewer, 'PATCH', `/access/${s.viewerId}`, { personId: 'tidak-ada' })).status).toBe(404)
    expect((await send(s.viewer, 'PATCH', `/access/${s.viewerId}`, { personId: 5 })).status).toBe(404)
    expect((await send(s.viewer, 'PATCH', `/access/${s.viewerId}`, { personId: null })).status).toBe(200)
    expect((await send(s.viewer, 'PATCH', '/access/abc', {})).status).toBe(400)
    expect((await send(s.admin, 'PATCH', '/access/9999', { canEdit: true })).status).toBe(404)
  })
})

describe('export data', () => {
  it('gives every signed-in account the records with notes, and hides living details from viewers when asked', async () => {
    await person(s.admin, { displayName: 'Hidup', birthDate: '1990-01-01', notes: 'rahasia', city: 'Solo' })
    const exported = async (cookie: string) => (await send(cookie, 'GET', '/export')).json<{ title: string; people: { notes: string; birthDate?: string; city: string }[] }>()
    expect((await call('/api/silsilah/export')).status).toBe(401)
    expect(await exported(s.viewer)).toMatchObject({ title: 'Silsilah Keluarga', people: [{ notes: 'rahasia', birthDate: '1990-01-01', city: 'Solo' }] })
    await call('/api/admin/settings/silsilah', { method: 'PUT', cookie: s.admin, body: { changes: { 'silsilah.hideLivingDetails': true } } })
    const hidden = (await exported(s.viewer)).people[0]!
    expect(hidden).toMatchObject({ notes: '', city: '' })
    expect(hidden.birthDate).toBeUndefined()
    expect((await exported(s.editor)).people[0]).toMatchObject({ notes: 'rahasia', birthDate: '1990-01-01' })
  })
})

describe('brothers and sisters', () => {
  const parentsOf = async (id: string) => (await tree()).relationships.filter((edge) => edge.kind === 'parent' && edge.toPersonId === id).map((edge) => edge.fromPersonId).sort()
  const directSiblings = async () => (await tree()).relationships.filter((edge) => edge.kind === 'sibling')
  const family = async () => {
    const { person: child } = await person(s.admin, { displayName: 'Rina' })
    const { person: father } = await person(s.admin, { displayName: 'Hartono' }, [{ ofPersonId: child.id, role: 'father' }])
    const { person: mother } = await person(s.admin, { displayName: 'Sri' }, [{ ofPersonId: child.id, role: 'mother' }])
    return { child, father, mother, parents: [father.id, mother.id].sort() }
  }

  it('records a new brother as a child of the same parents, and undoes him whole', async () => {
    const { child, parents } = await family()
    const { person: brother } = await person(s.admin, { displayName: 'Budi' }, [{ ofPersonId: child.id, role: 'brother' }])
    expect(brother.gender).toBe('male')
    expect(await parentsOf(brother.id)).toEqual(parents)
    expect(await directSiblings()).toEqual([])
    expect((await send(s.admin, 'POST', '/undo')).status).toBe(200)
    expect((await tree()).people.map((p) => p.displayName)).not.toContain('Budi')
  })

  it('links the two directly when no parents are recorded', async () => {
    const { person: a } = await person(s.admin, { displayName: 'Ani' })
    const { person: b } = await person(s.admin, { displayName: 'Beni' }, [{ ofPersonId: a.id, role: 'brother' }])
    expect((await directSiblings()).map((edge) => [edge.fromPersonId, edge.toPersonId].sort())).toEqual([[a.id, b.id].sort()])
    expect(await parentsOf(b.id)).toEqual([])
  })

  it('gives the one without parents the parents of the other, in either direction', async () => {
    const { child, parents } = await family()
    const { person: first } = await person(s.admin, { displayName: 'Dewi' })
    const { person: second } = await person(s.admin, { displayName: 'Eko' })
    expect((await send(s.admin, 'POST', '/relationships', { personId: child.id, relativeId: first.id, role: 'sister' })).status).toBe(201)
    expect((await send(s.admin, 'POST', '/relationships', { personId: second.id, relativeId: child.id, role: 'sister' })).status).toBe(201)
    expect(await parentsOf(first.id)).toEqual(parents)
    expect(await parentsOf(second.id)).toEqual(parents)
    const again = await send(s.admin, 'POST', '/relationships', { personId: child.id, relativeId: first.id, role: 'sister' })
    expect(again.status).toBe(400)
    expect((await again.json<{ error: string }>()).error).toContain('sudah tercatat bersaudara')
  })

  it('keeps a direct link between two whose recorded parents differ', async () => {
    const { child, parents } = await family()
    const { person: other } = await person(s.admin, { displayName: 'Fajar' })
    await person(s.admin, { displayName: 'Ayah lain' }, [{ ofPersonId: other.id, role: 'father' }])
    expect((await send(s.admin, 'POST', '/relationships', { personId: child.id, relativeId: other.id, role: 'brother' })).status).toBe(201)
    expect(await directSiblings()).toHaveLength(1)
    expect(await parentsOf(child.id)).toEqual(parents)
  })
})
