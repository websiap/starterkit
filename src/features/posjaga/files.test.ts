import { env, exports } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import { ORIGIN, call } from '../../../tests/helpers'
import type { FileInput, Report } from './contract'
import { parseRange } from './files'
import { arrive, done, exit, fill, get, id, incident, progress, startShift, submit, world, type Session } from './testing'

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
const WEBM = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 5, 6, 7, 8, 9, 10])

function put(session: Session, file: Omit<FileInput, 'id'> & { id?: string }, bytes = file.kind === 'photo' ? JPEG : WEBM, user = session.userId) {
  const form = new FormData()
  for (const key of ['kind', 'shift_id', 'owner_type', 'owner_id'] as const) form.set(key, file[key])
  form.set('user_id', String(user))
  form.set('file', new File([bytes], 'file'))
  if (file.kind === 'photo') form.set('thumb', new File([JPEG], 'thumb'))
  return exports.default.fetch(new Request(`${ORIGIN}/api/posjaga/files/${file.id ?? id()}`, { method: 'PUT', headers: { Origin: ORIGIN, Cookie: session.cookie }, body: form }))
}
const objects = async () => (await env.FILES.list()).objects.length

describe('files', () => {
  it('stores a photo once, at most three per record, and only what the bytes say', async () => {
    const { admin, budi, sari } = await world()
    const shift_id = await startShift(budi)
    const visit = arrive(shift_id)
    await done(budi, visit)
    const before = await objects()
    const photo = { id: id(), kind: 'photo', shift_id, owner_type: 'visit', owner_id: visit.payload.id } as const
    expect((await put(budi, photo)).status).toBe(201)
    expect((await put(budi, photo)).status).toBe(200)
    expect(await objects() - before).toBe(2)
    expect((await put(budi, { ...photo, owner_id: id() })).status).toBe(409)
    expect((await put(budi, { ...photo, id: id() }, WEBM)).status).toBe(415)
    expect((await put(budi, { ...photo, id: id() }, JPEG, sari.userId)).status).toBe(409)
    expect((await put(sari, { ...photo, id: id() })).status).toBe(404)
    for (const status of [201, 201, 409]) expect((await put(budi, { ...photo, id: id() })).status).toBe(status)
    expect(await objects() - before).toBe(6)
    await done(budi, ...fill(shift_id), submit(shift_id))
    expect((await put(budi, { ...photo, id: id() })).status).toBe(409)
    const report = await get<Report>(admin, `/api/admin/posjaga/reports/${shift_id}`)
    expect(report.guests[0]!.photos).toHaveLength(3)
    expect(report.guests[0]!.photos[0]).toBe(photo.id)
  })

  it('shows a file to admins, the uploader, and others only while it matters', async () => {
    const { admin, budi, sari } = await world()
    const shift_id = await startShift(budi)
    const visit = arrive(shift_id)
    const record = incident(shift_id)
    await done(budi, visit, record)
    const photo = { id: id(), kind: 'photo', shift_id, owner_type: 'visit', owner_id: visit.payload.id } as const
    const audio = { id: id(), kind: 'audio', shift_id, owner_type: 'incident', owner_id: record.payload.id } as const
    expect([(await put(budi, photo)).status, (await put(budi, audio)).status]).toEqual([201, 201])
    const seen = async (cookie: string) => Promise.all([photo, audio].map(async (file) => (await call(`/api/posjaga/files/${file.id}`, { cookie })).status))
    expect(await seen(sari.cookie)).toEqual([200, 200])
    await done(budi, exit(shift_id, visit.payload.id, 4), progress(shift_id, record.payload.id, 'closed'))
    expect(await seen(sari.cookie)).toEqual([404, 404])
    expect(await seen(budi.cookie)).toEqual([200, 200])
    expect(await seen(admin)).toEqual([200, 200])
    expect(await seen('')).toEqual([401, 401])
    const part = await call(`/api/posjaga/files/${audio.id}`, { cookie: admin, headers: { Range: 'bytes=2-5' } })
    expect([part.status, part.headers.get('Content-Range'), new Uint8Array(await part.arrayBuffer())]).toEqual([206, 'bytes 2-5/10', WEBM.slice(2, 6)])
    expect((await call(`/api/posjaga/files/${audio.id}`, { cookie: admin, headers: { Range: 'bytes=10-' } })).status).toBe(416)
    expect((await call(`/api/posjaga/files/${photo.id}?thumb=1`, { cookie: admin })).headers.get('Content-Type')).toBe('image/jpeg')
  })

  it('reads single ranges', () => {
    expect(parseRange(undefined, 10)).toBeUndefined()
    expect(parseRange('bytes=0-1,4-5', 10)).toBeUndefined()
    expect(parseRange('bytes=-3', 10)).toEqual({ offset: 7, length: 3 })
    expect(parseRange('bytes=8-99', 10)).toEqual({ offset: 8, length: 2 })
    expect(parseRange('bytes=10-', 10)).toBeNull()
  })
})
