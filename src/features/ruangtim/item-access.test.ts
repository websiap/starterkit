// Item overrides (SPEC "Item overrides"): one person's role on one item changes what they may do with it, never what
// they see; who may set them; and when they go.
import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { canSetItemRole } from './access'
import type { ActivityPage } from './contract-activity'
import type { ItemAccess } from './contract-access'
import type { Board } from './contract-tasks'
import { api, company, room, type Session } from './test-kit'

const main = () => env.DB.get(env.DB.idFromName('main'))
const query = <T>(sql: string, ...params: unknown[]) => runInDurableObject(main(), (_, state) => state.storage.sql.exec(sql, ...params).toArray() as T[])

async function setup() {
  const people = await company()
  const roomId = await room(people.manager, 'Proyek A', [people.member, people.contributor])
  const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
  const newCard = async (by: Session, name: string) => (await api<{ id: number }>(by, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name })).body.id
  return { people, roomId, board, newCard }
}
const setRole = (session: Session, type: string, id: number, userId: number, role: string | null) =>
  api(session, `/api/ruangtim/access/${type}/${id}`, 'PUT', { userId, role })

describe('canSetItemRole', () => {
  const contributor = { id: 1, role: 'contributor' as const }
  it('follows the limits of room roles, against the role the person ends up with', () => {
    expect(canSetItemRole(contributor, { id: 2, company: 'member', roomRole: 'member', current: 'member' }, 'contributor')).toBe(true)
    expect(canSetItemRole(contributor, { id: 2, company: 'member', roomRole: 'member', current: 'member' }, 'manager')).toBe(false)
    expect(canSetItemRole(contributor, { id: 2, company: 'manager', roomRole: 'manager', current: 'manager' }, 'member')).toBe(false)
    // Back to the room role: allowed only when that role is not above mine.
    expect(canSetItemRole(contributor, { id: 2, company: 'member', roomRole: 'member', current: 'contributor' }, null)).toBe(true)
    expect(canSetItemRole(contributor, { id: 2, company: 'manager', roomRole: 'manager', current: 'member' }, null)).toBe(false)
    expect(canSetItemRole(contributor, { id: 1, company: 'contributor', roomRole: 'contributor', current: 'contributor' }, 'member')).toBe(false)
    expect(canSetItemRole({ id: 1, role: 'owner' }, { id: 2, company: 'admin', roomRole: 'admin', current: 'admin' }, 'member')).toBe(false)
    expect(canSetItemRole({ id: 1, role: 'member' }, { id: 2, company: 'member', roomRole: 'member', current: 'member' }, 'member')).toBe(false)
  })
})

describe('item overrides', () => {
  it('raise or lower what one person may do with one card only', async () => {
    const { people, newCard } = await setup()
    const card = await newCard(people.manager, 'Denah')
    const other = await newCard(people.manager, 'Tampak')
    // An Anggota cannot edit a card that is not theirs; raised on this card, they can, and only on this one.
    expect((await api(people.member, `/api/ruangtim/cards/${card}`, 'PATCH', { name: 'Denah v2' })).status).toBe(403)
    expect((await setRole(people.manager, 'card', card, people.member.id, 'contributor')).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/cards/${card}`, 'PATCH', { name: 'Denah v2' })).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/cards/${other}`, 'PATCH', { name: 'Tampak v2' })).status).toBe(403)
    // A Kontributor lowered to Anggota on a card loses edit rights on it.
    expect((await setRole(people.manager, 'card', other, people.contributor.id, 'member')).status).toBe(200)
    expect((await api(people.contributor, `/api/ruangtim/cards/${other}`, 'PATCH', { name: 'Tampak v3' })).status).toBe(403)
    expect((await api(people.contributor, `/api/ruangtim/cards/${card}`, 'PATCH', { name: 'Denah v3' })).status).toBe(200)
    // Back to the room role.
    expect((await setRole(people.manager, 'card', card, people.member.id, null)).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/cards/${card}`, 'PATCH', { name: 'Denah v4' })).status).toBe(403)

    const view = (await api<ItemAccess>(people.manager, `/api/ruangtim/access/card/${other}`)).body
    expect(view.people.find(person => person.id === people.contributor.id)).toMatchObject({ roomRole: 'contributor', override: 'member', role: 'member' })
    expect(view.people.find(person => person.id === people.manager.id)!.choices).toEqual([]) // never myself
    const line = (await api<ActivityPage>(people.manager, '/api/ruangtim/activity?feature=tasks')).body.lines.find(entry => entry.action === 'card.access' && entry.rest === 'menjadi Anggota')
    expect(line).toMatchObject({ verb: 'mengubah akses Koko Kontributor di tugas', object: 'Tampak', rest: 'menjadi Anggota' })
  })

  it('work on posts, events, check-ins, and docs too', async () => {
    const { people, roomId } = await setup()
    const post = (await api<{ id: number }>(people.manager, '/api/ruangtim/posts', 'POST', { roomId, title: 'Rapat', body: null })).body.id
    expect((await api(people.member, `/api/ruangtim/posts/${post}`, 'PATCH', { title: 'Rapat Senin' })).status).toBe(403)
    expect((await setRole(people.manager, 'post', post, people.member.id, 'contributor')).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/posts/${post}`, 'PATCH', { title: 'Rapat Senin' })).status).toBe(200)
    const doc = (await api<{ id: number }>(people.manager, '/api/ruangtim/docs', 'POST', { roomId, title: 'Notulen', body: null })).body.id
    expect((await setRole(people.manager, 'doc', doc, people.member.id, 'manager')).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/docs/${doc}`, 'PATCH', { title: 'Notulen kickoff' })).status).toBe(200)
  })

  it('are set only by leaders of the item, within their own role, for people who see it', async () => {
    const { people, newCard } = await setup()
    const card = await newCard(people.member, 'Milik Budi')
    expect((await setRole(people.member, 'card', card, people.contributor.id, 'member')).status).toBe(403) // Anggota manage nothing, even their own card
    expect((await api<ItemAccess>(people.member, `/api/ruangtim/access/card/${card}`)).body.people.every(person => person.choices.length === 0)).toBe(true)
    expect((await setRole(people.contributor, 'card', card, people.member.id, 'manager')).status).toBe(403) // above their own role
    expect((await setRole(people.contributor, 'card', card, people.manager.id, 'member')).status).toBe(403) // someone above them
    expect((await setRole(people.contributor, 'card', card, people.member.id, 'contributor')).status).toBe(200)
    expect((await setRole(people.manager, 'card', card, people.admin.id, 'member')).status).toBe(404) // not in the room
    expect((await api(people.manager, `/api/ruangtim/access/room/${card}`, 'PUT', { userId: people.member.id, role: 'member' })).status).toBe(404)

    // A secret card: people not on it do not see it, so it has no role for them to change.
    const secret = await newCard(people.manager, 'Rahasia')
    await api(people.manager, `/api/ruangtim/cards/${secret}`, 'PATCH', { memberIds: [people.manager.id] })
    expect((await api(people.manager, `/api/ruangtim/cards/${secret}`, 'PATCH', { secret: true })).status).toBe(200)
    expect((await setRole(people.manager, 'card', secret, people.member.id, 'manager')).status).toBe(404)
    expect((await api(people.member, `/api/ruangtim/access/card/${secret}`)).status).toBe(404)
  })

  it('go when the person leaves the room, and when a card moves to a room they are not in', async () => {
    const { people, roomId, newCard } = await setup()
    const card = await newCard(people.manager, 'Denah')
    const moving = await newCard(people.manager, 'Pindah')
    await setRole(people.manager, 'card', card, people.member.id, 'contributor')
    await setRole(people.manager, 'card', moving, people.contributor.id, 'member')
    await setRole(people.manager, 'card', moving, people.member.id, 'contributor')

    expect((await api(people.manager, `/api/ruangtim/rooms/${roomId}/members/${people.member.id}`, 'DELETE')).status).toBe(200)
    expect(await query('SELECT item_id FROM rt_item_access WHERE user_id = ?', people.member.id)).toEqual([])

    const target = await room(people.manager, 'Proyek B', [people.contributor])
    const targetBoard = (await api<Board>(people.manager, `/api/ruangtim/rooms/${target}/board`)).body
    expect((await api(people.manager, `/api/ruangtim/cards/${moving}/move`, 'POST', { listId: targetBoard.lists[0]!.id, index: null })).status).toBe(200)
    expect(await query('SELECT user_id, role FROM rt_item_access WHERE item_id = ?', moving)).toEqual([{ user_id: people.contributor.id, role: 'member' }])
  })
})
