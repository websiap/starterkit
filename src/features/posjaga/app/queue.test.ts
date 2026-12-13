import { exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { ORIGIN, call } from '../../../../tests/helpers'
import type { FileInput, OfficerState, Op, Report } from '../contract'
import { arrive, at, done, exit, fill, get, id, incident, op, progress, startShift, stateOf, submit, world, SLOT, type Session } from '../testing'
import { dependents, replay, type QueuedFile, type QueuedOp } from './queue'
import { nextBatch, sender, type Store } from './send'

const EMPTY: OfficerState = { institution: '', schedule: [], shift: null, guests: [], incidents: [] }
const start = (shift: string) => op('shift.start', { id: shift, slot: SLOT, started_at: at(-3600), lat: null, lng: null })
const queued = (...ops: { op_id: string; type: string; payload: unknown }[]) => ops.map((item, index): QueuedOp => ({ seq: index + 1, userId: 1, op: item as Op, label: item.type, status: 'pending', createdAt: 0 }))

describe('replay', () => {
  it('shows waiting work on the snapshot', () => {
    const shift = id()
    const visit = arrive(shift)
    const record = incident(shift)
    const queue = queued(start(shift), visit, exit(shift, visit.payload.id, 3), record, progress(shift, record.payload.id, 'closed'), progress(shift, record.payload.id, 'handled'), ...fill(shift))
    const view = replay(EMPTY, queue)
    expect(view).toMatchObject({ shift: { id: shift, slot_name: 'Pagi', data: { e: { none: true } } }, guests: [{ remaining: 1 }], incidents: [{ status: 'closed', updates: [{}, {}] }], closing: [] })
    const closed = replay(EMPTY, [...queue, ...queued(submit(shift))])
    expect(closed).toMatchObject({ shift: null, closing: [{ id: shift }] })
    const next = id()
    expect(replay(EMPTY, [...queue, ...queued(submit(shift), start(next))])).toMatchObject({ shift: { id: next }, closing: [{ id: shift }], guests: [{ remaining: 1 }], incidents: [] })
  })

  it('applies nothing twice and leaves out refused work', () => {
    const shift = id()
    const visit = arrive(shift)
    const queue = queued(start(shift), visit, exit(shift, visit.payload.id, 3))
    const seen = replay(EMPTY, queue)
    expect(replay({ ...seen }, queue).guests).toEqual(seen.guests)
    queue[2]!.status = 'failed'
    expect(replay(EMPTY, queue).guests[0]!.remaining).toBe(4)
  })
})

it('finds what depends on an operation', () => {
  const shift = id()
  const visit = arrive(shift)
  const record = incident(shift)
  const update = progress(shift, record.payload.id, 'handled')
  const queue = queued(start(shift), visit, exit(shift, visit.payload.id, 1), record, update)
  const file = (owner_id: string) => ({ id: id(), userId: 1, createdAt: 0, input: { id: '', shift_id: shift, kind: 'photo', owner_type: 'visit', owner_id } as FileInput })
  const files = [file(visit.payload.id), file(update.payload.id)]
  const of = (index: number) => { const found = dependents(queue, files, queue[index]!); return [found.ops.length, found.files.length] }
  expect([of(0), of(1), of(2), of(3), of(4)]).toEqual([[5, 2], [2, 1], [1, 0], [2, 1], [1, 1]])
})

it('limits a batch by count and size, and stops before a submission', () => {
  const shift = id()
  expect(nextBatch(queued(...Array.from({ length: 60 }, () => arrive(shift))))).toHaveLength(50)
  expect(nextBatch(queued(...Array.from({ length: 20 }, () => op('section.save', { shift_id: shift, section: 'e', value: { none: false, damage: 'x'.repeat(50_000), found: '', reportedTo: '' } }))))).toHaveLength(8)
  expect(nextBatch(queued(...fill(shift), submit(shift), start(id())))).toHaveLength(2)
})

/** The outbox in memory, with the same rules as app/store.ts. */
function memory() {
  const data = { ops: [] as QueuedOp[], files: [] as QueuedFile[], snapshot: null as OfficerState | null }
  const store: Store = {
    ops: async () => structuredClone(data.ops), files: async () => data.files.map(({ blob: _, thumb: __, ...entry }) => entry), file: async (file) => data.files.find((item) => item.id === file) ?? null,
    mark: async (results) => { for (const { seq, status, error } of results) Object.assign(data.ops.find((item) => item.seq === seq)!, { status, error }) },
    markFile: async (file, error) => { data.files.find((item) => item.id === file)!.error = error ?? undefined },
    removeFile: async (file) => { data.files = data.files.filter((item) => item.id !== file) },
    saveSnapshot: async (_, state, shown) => { data.snapshot = state; data.ops = data.ops.filter((item) => !shown.includes(item.seq)) },
  }
  const add = (...ops: Parameters<typeof queued>) => { for (const item of queued(...ops)) data.ops.push({ ...item, seq: (data.ops.at(-1)?.seq ?? 0) + 1 }) }
  const photo = (shift_id: string, owner_id: string) => {
    const blob = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1])])
    const file = id()
    data.files.push({ id: file, userId: 1, createdAt: 0, blob, thumb: blob, input: { id: file, shift_id, kind: 'photo', owner_type: 'visit', owner_id } })
  }
  return { data, store, add, photo }
}
const http = (session: Session, log: string[] = [], fail?: (path: string) => Response | 'offline' | undefined): typeof fetch => async (path, init) => {
  log.push(String(path).replace(/[0-9a-f-]{36}/, ':id'))
  const failed = fail?.(String(path))
  if (failed === 'offline') throw new TypeError('offline')
  const request = new Request(ORIGIN + String(path), init)
  request.headers.set('Origin', ORIGIN)
  request.headers.set('Cookie', session.cookie)
  return failed ?? exports.default.fetch(request)
}

describe('sending', () => {
  it('sends operations, files, then the report, and forgets what the snapshot shows', async () => {
    const { admin, budi } = await world()
    const { data, store, add, photo } = memory()
    const shift = id()
    const next = id()
    const visit = arrive(shift)
    add(start(shift), visit, ...fill(shift), submit(shift), start(next))
    photo(shift, visit.payload.id)
    const log: string[] = []
    expect(await sender(store, budi.userId, http(budi, log))()).toEqual({ phase: 'ok' })
    expect(log).toEqual(['/api/posjaga/sync', '/api/posjaga/files/:id', '/api/posjaga/sync', '/api/posjaga/sync', '/api/posjaga/state'])
    expect([data.ops, data.files]).toEqual([[], []])
    expect(data.snapshot?.shift?.id).toBe(next)
    expect((await get<Report>(admin, `/api/admin/posjaga/reports/${shift}`)).guests[0]!.photos).toHaveLength(1)
  })

  it('keeps everything when the answer is lost, and repeats it without doubling', async () => {
    const { budi } = await world()
    const { data, store, add } = memory()
    const shift = id()
    add(start(shift), arrive(shift))
    const lost: typeof fetch = async (path, init) => { await http(budi)(path, init); throw new TypeError('lost') }
    expect(await sender(store, budi.userId, lost)()).toEqual({ phase: 'offline' })
    expect(data.ops).toHaveLength(2)
    expect(await sender(store, budi.userId, http(budi))()).toEqual({ phase: 'ok' })
    expect([data.ops.length, data.snapshot?.guests.length]).toEqual([0, 1])
  })

  it('holds the report back while something of its shift is refused, until it is discarded', async () => {
    const { budi, sari } = await world()
    const shift = await startShift(budi)
    const visit = arrive(shift)
    await done(budi, visit)
    await done(sari, exit(await startShift(sari), visit.payload.id, 4))
    const { data, store, add } = memory()
    add(exit(shift, visit.payload.id, 4), ...fill(shift), submit(shift))
    await sender(store, budi.userId, http(budi))()
    expect(data.ops.map((entry) => [entry.op.type, entry.status])).toEqual([['guest.exit', 'failed'], ['shift.submit', 'pending']])
    expect(data.ops[0]!.error).toMatch(/keluar semuanya/)
    const gone = dependents(data.ops, [], data.ops[0]!).ops.map((entry) => entry.seq)
    data.ops = data.ops.filter((entry) => !gone.includes(entry.seq))
    expect(await sender(store, budi.userId, http(budi))()).toEqual({ phase: 'ok' })
    expect((await stateOf(budi)).shift).toBeNull()
  })

  it('keeps the work of a refused shift, and of a session that ended', async () => {
    const { budi, sari } = await world()
    await startShift(budi)
    const { data, store, add } = memory()
    const shift = id()
    add(start(shift), arrive(shift), ...fill(shift))
    await sender(store, budi.userId, http(budi))()
    expect(data.ops.map((entry) => entry.status)).toEqual(['failed', 'pending', 'pending', 'pending'])
    data.ops[0]!.status = 'pending'
    expect(await sender(store, budi.userId, http({ ...budi, cookie: '' }))()).toEqual({ phase: 'auth' })
    expect(await sender(store, budi.userId, http(sari))()).toEqual({ phase: 'auth' })
    expect(await sender(store, budi.userId, http(budi, [], () => new Response('<html>', { status: 200 })))()).toMatchObject({ phase: 'error' })
    expect(data.ops).toHaveLength(4)
    expect((await call('/api/posjaga/state', { cookie: sari.cookie })).status).toBe(200)
  })
})
