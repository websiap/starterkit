import { describe, expect, it } from 'vitest'
import type { Board } from './contract-tasks'
import type { LiveEvent } from './realtime'
import { call, ORIGIN } from '../../../tests/helpers'
import { api, company, room, type Session } from './test-kit'

// Phase 2: the live socket. Events say what changed, never the content, and only to people who may see it.

const connect = (cookie: string, origin = ORIGIN) => call('/api/ruangtim/live', { cookie, headers: { Upgrade: 'websocket', Origin: origin } })

/** An open socket for `session` that collects every event it receives. */
async function listen(session: Session) {
  const response = await connect(session.cookie)
  expect(response.status).toBe(101)
  const ws = response.webSocket!
  ws.accept()
  const events: LiveEvent[] = []
  let closed: number | null = null
  ws.addEventListener('message', event => { events.push(JSON.parse(String(event.data)) as LiveEvent) })
  ws.addEventListener('close', event => { closed = event.code })
  return { ws, events, closed: () => closed }
}

/** Lets queued socket messages arrive. */
const settle = () => new Promise(resolve => setTimeout(resolve, 50))
const roomEvents = (events: LiveEvent[]) => events.filter(event => event.t === 'room')

describe('live socket', () => {
  it('refuses anonymous and cross-origin connections', async () => {
    expect((await connect('')).status).toBe(401)
    const people = await company()
    expect((await connect(people.member.cookie, 'https://untrusted.example')).status).toBe(403)
  })

  it('says which room changed, only to people who see it, and never the content', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Renovasi', [people.member])
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
    const member = await listen(people.member)
    const outsider = await listen(people.contributor)
    const admin = await listen(people.admin)
    await settle()
    expect(member.events[0]).toMatchObject({ t: 'ready' })

    const created = await api<{ id: number }>(people.manager, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: 'Denah lantai 2' })
    expect(created.status).toBe(201)
    await settle()
    expect(roomEvents(member.events)).toEqual([{ t: 'room', roomId, what: 'cards' }])
    expect(roomEvents(admin.events)).toEqual([{ t: 'room', roomId, what: 'cards' }])
    expect(roomEvents(outsider.events)).toEqual([])
    expect(JSON.stringify(member.events)).not.toContain('Denah')
    for (const socket of [member, outsider, admin]) socket.ws.close()
  })

  it('tells only the members of a secret card and Pengelolaan', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Keuangan', [people.member, people.contributor])
    const board = (await api<Board>(people.manager, `/api/ruangtim/rooms/${roomId}/board`)).body
    const id = (await api<{ id: number }>(people.manager, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: 'Gaji', memberIds: [people.manager.id, people.contributor.id] })).body.id
    expect((await api(people.manager, `/api/ruangtim/cards/${id}`, 'PATCH', { secret: true })).status).toBe(200)
    const member = await listen(people.member)
    const onCard = await listen(people.contributor)
    const owner = await listen(people.owner)
    await settle()

    expect((await api(people.manager, `/api/ruangtim/cards/${id}`, 'PATCH', { name: 'Gaji Desember' })).status).toBe(200)
    expect((await api(people.manager, `/api/ruangtim/cards/${id}/checklists`, 'POST', { name: 'Langkah' })).status).toBe(201)
    await settle()
    expect(roomEvents(member.events)).toEqual([])
    expect(roomEvents(onCard.events).length).toBeGreaterThan(0)
    expect(roomEvents(owner.events).length).toBeGreaterThan(0)

    // A public card in the same room still reaches everyone in it.
    await api(people.manager, '/api/ruangtim/cards', 'POST', { listId: board.lists[0]!.id, name: 'Rapat' })
    await settle()
    expect(roomEvents(member.events)).toEqual([{ t: 'room', roomId, what: 'cards' }])
    for (const socket of [member, onCard, owner]) socket.ws.close()
  })

  it('tells a person added to a room to refresh their rooms, and the room about its new member', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'Desain')
    const member = await listen(people.member)
    await settle()
    expect((await api(people.manager, `/api/ruangtim/rooms/${roomId}/members`, 'POST', { userIds: [people.member.id] })).status).toBe(200)
    await settle()
    expect(member.events).toContainEqual({ t: 'me' })
    expect(member.events).toContainEqual({ t: 'room', roomId, what: 'room' })
    member.ws.close()
  })

  it('shows who is online and closes the socket of a session that ended', async () => {
    const people = await company()
    const owner = await listen(people.owner)
    await settle()
    const member = await listen(people.member)
    await settle()
    expect(owner.events).toContainEqual({ t: 'presence', userId: people.member.id, online: true })
    const ready = member.events.find(event => event.t === 'ready')
    expect(ready && ready.t === 'ready' && ready.online.sort()).toEqual([people.owner.id, people.member.id].sort())

    expect((await api(people.member, '/api/auth/logout', 'POST')).status).toBe(200)
    await settle()
    expect(member.closed()).toBe(4001)
    owner.ws.close()
  })

  it('closes the socket of a person who is deactivated', async () => {
    const people = await company()
    const member = await listen(people.member)
    await settle()
    expect((await api(people.owner, `/api/admin/ruangtim/members/${people.member.id}`, 'PATCH', { active: false })).status).toBe(200)
    await settle()
    expect(member.closed()).toBe(4001)
  })

  it('tells only the participants of a secret event and the recipients of a secret check-in', async () => {
    const people = await company()
    const roomId = await room(people.manager, 'HRD', [people.member, people.contributor])
    const member = await listen(people.member)
    const contributor = await listen(people.contributor)
    await settle()
    const start = Date.now() + 86_400_000
    expect((await api(people.manager, '/api/ruangtim/events', 'POST', { roomId, title: 'Evaluasi', startsAt: start, endsAt: start + 3_600_000, participantIds: [people.contributor.id], secret: true })).status).toBe(201)
    expect((await api(people.manager, '/api/ruangtim/checkins', 'POST', { roomId, question: 'Gaji aman?', days: [0], time: '09:00', recipientIds: [people.contributor.id], secret: true })).status).toBe(201)
    await settle()
    expect(roomEvents(member.events)).toEqual([])
    expect(roomEvents(contributor.events)).toEqual([{ t: 'room', roomId, what: 'events' }, { t: 'room', roomId, what: 'checkins' }])
    expect(JSON.stringify(contributor.events)).not.toContain('Evaluasi')
    for (const socket of [member, contributor]) socket.ws.close()
  })
})
