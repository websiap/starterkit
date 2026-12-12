import { runInDurableObject } from 'cloudflare:test'
import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import type { Me, Room } from './contract'
import type { Board, RoomCard } from './contract-tasks'
import { api, company, room } from './test-kit'

// Phase 1: rooms, their members and room roles, settings, archive, and the owner's starter rooms.

const inMain = <R>(callback: (sql: SqlStorage) => R) => runInDurableObject(env.DB.get(env.DB.idFromName('main')), (_, state) => callback(state.storage.sql))

describe('rooms', () => {
  it('lets Managers and above create rooms with a template; members of the room only see it', async () => {
    const people = await company()
    const id = await room(people.manager, 'Proyek Bu Sari', [people.member], 'client')
    const board = await api<Board>(people.member, `/api/ruangtim/rooms/${id}/board`)
    expect(board.status).toBe(200)
    expect(board.body.lists.map(list => list.name)).toEqual(['Antrean', 'Desain & konsep', 'Anggaran & approval', 'Pengadaan', 'Pelaksanaan lapangan', 'Verifikasi & serah terima', 'Selesai'])
    expect(board.body.lists.at(-1)!.completeType).toBe('done')

    for (const who of [people.contributor, people.member]) {
      expect((await api(who, '/api/ruangtim/rooms', 'POST', { name: 'X', kind: 'team' })).status).toBe(403)
    }
    // Not a member: answers like a missing room. Administrators see every room.
    expect((await api(people.contributor, `/api/ruangtim/rooms/${id}`)).status).toBe(404)
    expect((await api(people.contributor, `/api/ruangtim/rooms/${id}/board`)).status).toBe(404)
    expect((await api(people.admin, `/api/ruangtim/rooms/${id}/board`)).status).toBe(200)
    const list = await api<RoomCard[]>(people.member, '/api/ruangtim/rooms')
    expect(list.body.map(card => card.name)).toEqual(['HQ', 'Proyek Bu Sari'])
    expect(list.body[1]).toMatchObject({ memberCount: 2, openCards: 0, member: true })
    expect((await api<RoomCard[]>(people.contributor, '/api/ruangtim/rooms')).body.map(card => card.name)).toEqual(['HQ'])
    expect((await api<Me>(people.member, '/api/ruangtim/me')).body.rooms.map(r => r.name)).toEqual(['HQ', 'Proyek Bu Sari'])
    expect(await inMain(sql => sql.exec("SELECT action FROM rt_activity WHERE room_id = ? ORDER BY id", id).toArray().map(row => row.action))).toEqual(['room.create', 'room.member.add'])
  })

  it('changes settings for those who manage the room; the default tab stays a feature the room has', async () => {
    const people = await company()
    const id = await room(people.manager, 'Desain', [people.contributor, people.member])
    expect((await api(people.member, `/api/ruangtim/rooms/${id}`, 'PATCH', { name: 'Y' })).status).toBe(403)
    expect((await api(people.contributor, `/api/ruangtim/rooms/${id}`, 'PATCH', { name: 'Desain Interior', features: ['tasks', 'chat'], defaultTab: 'chat' })).status).toBe(200)
    let detail = (await api<Room>(people.member, `/api/ruangtim/rooms/${id}`)).body
    expect(detail).toMatchObject({ name: 'Desain Interior', features: ['tasks', 'chat'], defaultTab: 'chat', myRole: 'member' })
    await api(people.contributor, `/api/ruangtim/rooms/${id}`, 'PATCH', { features: ['tasks'] })
    detail = (await api<Room>(people.member, `/api/ruangtim/rooms/${id}`)).body
    expect(detail).toMatchObject({ features: ['tasks'], defaultTab: 'tasks' })
    expect((await api(people.contributor, `/api/ruangtim/rooms/${id}`, 'PATCH', { features: [] })).status).toBe(400)
    expect((await api(people.contributor, `/api/ruangtim/rooms/${id}`, 'PATCH', { defaultTab: 'events' })).status).toBe(400)
  })

  it('archives and restores rooms (never HQ); an archived room is read-only', async () => {
    const people = await company()
    const id = await room(people.manager, 'Lama', [people.member])
    const hq = (await api<Me>(people.owner, '/api/ruangtim/me')).body.rooms[0]!.id
    expect((await api(people.owner, `/api/ruangtim/rooms/${hq}`, 'PATCH', { archived: true })).status).toBe(409)
    expect((await api(people.manager, `/api/ruangtim/rooms/${id}`, 'PATCH', { archived: true })).status).toBe(200)
    const board = (await api<Board>(people.member, `/api/ruangtim/rooms/${id}/board`)).body
    expect((await api(people.member, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: 'Baru' })).status).toBe(409)
    expect((await api(people.manager, `/api/ruangtim/rooms/${id}`, 'PATCH', { name: 'Ganti' })).status).toBe(409)
    expect((await api<RoomCard[]>(people.member, '/api/ruangtim/rooms')).body.find(card => card.id === id)?.archived).toBe(true)
    expect((await api(people.manager, `/api/ruangtim/rooms/${id}`, 'PATCH', { archived: false })).status).toBe(200)
    expect((await api(people.member, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: 'Baru' })).status).toBe(201)
  })
})

describe('room members and roles', () => {
  it('adds and removes members; a room role raises or lowers, never above the one who gives it', async () => {
    const people = await company()
    const id = await room(people.manager, 'Finance', [people.contributor])
    const path = `/api/ruangtim/rooms/${id}/members`
    expect((await api(people.member, path, 'POST', { userIds: [people.member.id] })).status).toBe(404)
    expect((await api(people.contributor, path, 'POST', { userIds: [people.member.id], role: 'contributor' })).body).toEqual({ added: 1 })
    let detail = (await api<Room>(people.member, `/api/ruangtim/rooms/${id}`)).body
    expect(detail.myRole).toBe('contributor')
    expect(detail.members.find(m => m.id === people.member.id)).toMatchObject({ role: 'contributor', companyRole: 'member', roomRole: 'contributor' })

    // A Kontributor cannot make someone Manager, nor lower a Manager.
    expect((await api(people.contributor, `${path}/${people.member.id}`, 'PATCH', { role: 'manager' })).status).toBe(403)
    expect((await api(people.contributor, `${path}/${people.manager.id}`, 'PATCH', { role: 'member' })).status).toBe(403)
    expect((await api(people.manager, `${path}/${people.member.id}`, 'PATCH', { role: null })).status).toBe(200)
    detail = (await api<Room>(people.member, `/api/ruangtim/rooms/${id}`)).body
    expect(detail.myRole).toBe('member')
    // Overrides never apply to Pengelolaan.
    await api(people.manager, path, 'POST', { userIds: [people.admin.id] })
    expect((await api(people.manager, `${path}/${people.admin.id}`, 'PATCH', { role: 'member' })).status).toBe(409)

    expect((await api(people.member, `${path}/${people.contributor.id}`, 'DELETE')).status).toBe(403)
    expect((await api(people.member, `${path}/${people.member.id}`, 'DELETE')).status).toBe(200)
    expect((await api(people.member, `/api/ruangtim/rooms/${id}`)).status).toBe(404)
    const hq = (await api<Me>(people.owner, '/api/ruangtim/me')).body.rooms[0]!.id
    expect((await api(people.owner, `/api/ruangtim/rooms/${hq}/members/${people.member.id}`, 'DELETE')).status).toBe(409)
  })
})

describe('owner setup', () => {
  it('makes one room per work style with two example cards; only the Super User and Administrators', async () => {
    const people = await company()
    expect((await api(people.manager, '/api/admin/ruangtim/work-styles', 'POST', { styles: ['divisions'] })).status).toBe(403)
    const made = await api<{ roomIds: number[] }>(people.owner, '/api/admin/ruangtim/work-styles', 'POST', { styles: ['divisions', 'approvals'] })
    expect(made.status).toBe(201)
    expect(made.body.roomIds).toHaveLength(2)
    const board = (await api<Board>(people.owner, `/api/ruangtim/rooms/${made.body.roomIds[0]}/board`)).body
    expect(board.lists.map(list => list.name)).toEqual(['Antrean', 'Dikerjakan', 'Selesai', 'Batal'])
    expect(board.cards).toHaveLength(2)
    expect(board.labels).toEqual([expect.objectContaining({ name: 'Contoh' })])
    expect(board.cards.every(card => card.dueAt! > Date.now() && card.members[0] === people.owner.id)).toBe(true)
    // Due at 17.00 company time, not at the minute the rooms were made.
    const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Jakarta' })
    expect(board.cards.map(card => hour.format(card.dueAt!))).toEqual(['17:00', '17:00'])
    // Running it again skips rooms that exist.
    expect((await api<{ roomIds: number[] }>(people.owner, '/api/admin/ruangtim/work-styles', 'POST', { styles: ['divisions'] })).body.roomIds).toEqual([])
    expect((await api(people.owner, '/api/admin/ruangtim/work-styles', 'POST', { styles: [] })).status).toBe(400)
    const donor = (await api<{ roomIds: number[] }>(people.owner, '/api/admin/ruangtim/work-styles', 'POST', { styles: ['programs'] })).body.roomIds[0]
    expect((await api<Board>(people.owner, `/api/ruangtim/rooms/${donor}/board`)).body.lists.map(list => list.name))
      .toEqual(['Antrean', 'Desain program', 'Anggaran & approval donor', 'Pengadaan logistik', 'Implementasi lapangan', 'Laporan & pertanggungjawaban', 'Selesai'])
  })
})
