import { beforeEach, describe, expect, it } from 'vitest'
import type { AccessRow, DuplicatePair, MergeResult, PersonDetail, PersonWrite, TreeData } from './contract'
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'

let admin: string
let viewer: string
let viewerId: number
beforeEach(async () => {
  admin = (await bootstrapAdmin()).cookie
  viewer = await accountSession(admin, 'viewer')
  viewerId = (await (await call('/api/silsilah/access', { cookie: admin })).json<{ accounts: AccessRow[] }>()).accounts.find((row) => row.username === 'viewer')!.userId
})

const send = (cookie: string, method: string, path: string, body?: unknown) => call(`/api/silsilah${path}`, { method, cookie, body })
const person = async (body: Record<string, unknown>, relations?: unknown[]) => (await (await send(admin, 'POST', '/people', { ...body, relations })).json<PersonWrite>()).person
const tree = async () => (await send(admin, 'GET', '/tree')).json<TreeData>()
const merge = (keep: { id: string; version?: number }, remove: { id: string; version?: number }) => send(admin, 'POST', '/merge', { keepId: keep.id, removeId: remove.id, keepVersion: keep.version, removeVersion: remove.version })

describe('duplicates', () => {
  it('lists look-alike people to editors, with how many links each has', async () => {
    await person({ displayName: 'Budi Santoso', birthDate: '1966-01-15' })
    const twin = await person({ displayName: 'Budi Santosa', birthDate: '1966-01-15' })
    await person({ displayName: 'Siti Aminah' })
    await person({ displayName: 'Anak', relations: undefined }, [{ ofPersonId: twin.id, role: 'father' }])
    const { pairs } = await (await send(admin, 'GET', '/duplicates')).json<{ pairs: DuplicatePair[] }>()
    expect(pairs).toHaveLength(1)
    expect([pairs[0]!.a.displayName, pairs[0]!.b.displayName].sort()).toEqual(['Budi Santosa', 'Budi Santoso'])
    expect([pairs[0]!.a, pairs[0]!.b].find((side) => side.displayName === 'Budi Santosa')!.relationships).toBe(1)
    expect((await send(viewer, 'GET', '/duplicates')).status).toBe(403)
  })

  it('does not offer a parent and child who share a name', async () => {
    const child = await person({ displayName: 'Budi Santoso' })
    await person({ displayName: 'Budi Santoso' }, [{ ofPersonId: child.id, role: 'father' }])
    expect(await (await send(admin, 'GET', '/duplicates')).json<{ pairs: DuplicatePair[] }>()).toEqual({ pairs: [] })
  })
})

describe('merge', () => {
  it('fills empty fields, moves relationships, drops repeats, and deletes the other person', async () => {
    const child = await person({ displayName: 'Anak' })
    const spouse = await person({ displayName: 'Istri' })
    const keep = await person({ displayName: 'Budi', city: 'Solo' }, [{ ofPersonId: child.id, role: 'father' }])
    const gone = await person({ displayName: 'Budi S.', birthDate: '1966-01-15', city: 'Jakarta', notes: 'Dari bibi', gender: 'male' }, [{ ofPersonId: child.id, role: 'father' }, { ofPersonId: spouse.id, role: 'husband' }])
    const response = await merge(keep, gone)
    expect(response.status).toBe(200)
    const result = await response.json<MergeResult>()
    expect(result).toMatchObject({ moved: 1, skipped: 1 })
    expect(result.person).toMatchObject({ displayName: 'Budi', city: 'Solo', birthDate: '1966-01-15', notes: 'Dari bibi' })
    const after = await tree()
    expect(after.people.map((p) => p.displayName).sort()).toEqual(['Anak', 'Budi', 'Istri'])
    const kept = (await (await send(admin, 'GET', `/people/${keep.id}`)).json<PersonDetail>()).relationships
    expect(kept.map((r) => `${r.kind}:${r.fromPersonId === keep.id ? 'keep' : r.toPersonId === keep.id ? 'keep' : 'x'}`).sort()).toEqual(['parent:keep', 'partner:keep'])
    expect((await send(admin, 'GET', `/people/${gone.id}`)).status).toBe(404)
  })

  it('joins notes that differ, and follows an account to the kept person', async () => {
    const keep = await person({ displayName: 'A', notes: 'Satu' })
    const gone = await person({ displayName: 'A.', notes: 'Dua' })
    await send(admin, 'PATCH', `/access/${viewerId}`, { personId: gone.id })
    const { person: merged } = await (await merge(keep, gone)).json<MergeResult>()
    expect(merged.notes).toBe('Satu\n\nDua')
    expect((await (await send(viewer, 'GET', '/access')).json<{ me: { personId: string } }>()).me.personId).toBe(keep.id)
  })

  it('answers 409 for a stale version, 403 to a viewer, and refuses the same person twice', async () => {
    const a = await person({ displayName: 'A' })
    const b = await person({ displayName: 'B' })
    await send(admin, 'PATCH', `/people/${b.id}`, { version: b.version, city: 'Solo' })
    expect((await merge(a, b)).status).toBe(409)
    expect((await merge(a, a)).status).toBe(400)
    expect((await send(viewer, 'POST', '/merge', { keepId: a.id, removeId: b.id, keepVersion: 1, removeVersion: 2 })).status).toBe(403)
    expect((await tree()).people).toHaveLength(2)
  })

  it('drops a link that would make a person their own ancestor', async () => {
    const grand = await person({ displayName: 'Kakek' })
    const parent = await person({ displayName: 'Bapak' }, [{ ofPersonId: grand.id, role: 'son' }])
    const child = await person({ displayName: 'Anak' }, [{ ofPersonId: parent.id, role: 'son' }])
    // A descendant entered under the same name: merging them would make Anak a parent of Kakek, Anak's own ancestor.
    const twin = await person({ displayName: 'Kakek 2' }, [{ ofPersonId: child.id, role: 'son' }])
    const result = await (await merge(grand, twin)).json<MergeResult>()
    expect(result).toMatchObject({ moved: 0, skipped: 1 })
    expect((await tree()).relationships).toHaveLength(2)
  })
})
