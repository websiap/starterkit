import { runInDurableObject } from 'cloudflare:test'
import { env, exports } from 'cloudflare:workers'
import { expect, it } from 'vitest'
import { ORIGIN, call } from '../../../tests/helpers'
import type { Guest, Incident } from './contract'
import { arrive, done, exit, fill, get, id, incident, incidentOf, op, progress, startShift, stateOf, submit, sync, world, at, type Session } from './testing'

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])
async function photo(session: Session, shift_id: string, owner_type: string, owner_id: string) {
  const form = new FormData()
  for (const [key, value] of Object.entries({ kind: 'photo', shift_id, owner_type, owner_id, user_id: String(session.userId) })) form.set(key, value)
  form.set('file', new File([JPEG], 'a.jpg', { type: 'image/jpeg' }))
  form.set('thumb', new File([JPEG], 'b.jpg', { type: 'image/jpeg' }))
  const response = await exports.default.fetch(new Request(`${ORIGIN}/api/posjaga/files/${id()}`, { method: 'PUT', body: form, headers: { Cookie: session.cookie, Origin: ORIGIN } }))
  expect(response.status).toBe(201)
}
const remove = (cookie: string, report: string) => call(`/api/admin/posjaga/reports/${report}`, { method: 'DELETE', cookie })
const rows = () => runInDurableObject(env.DB.getByName('main'), (_, { storage }) => Object.fromEntries(['shifts', 'visits', 'visit_exits', 'visit_stays', 'incidents', 'incident_updates', 'files']
  .map((table) => [table, storage.sql.exec<{ n: number }>(`SELECT COUNT(*) AS n FROM pj_${table}`).one().n])))
const objects = async () => (await env.FILES.list()).objects.length

it('deletes a report with all it recorded, what others added to that, and its files', async () => {
  const { admin, budi, sari } = await world()
  const trial = await startShift(budi)
  const visit = arrive(trial), event = incident(trial)
  await done(budi, ...fill(trial), visit, event)
  await photo(budi, trial, 'visit', visit.payload.id)
  // The other officer's report adds to the trial's guest and incident.
  const real = await startShift(sari)
  const update = progress(real, event.payload.id, 'handled')
  await done(sari, exit(real, visit.payload.id, 1), op('guest.overnight', { id: id(), visit_id: visit.payload.id, shift_id: real, overnight: true, changed_at: at(-20) }), update)
  await photo(sari, real, 'incident_update', update.payload.id)
  await done(budi, submit(trial))
  expect(await objects()).toBe(4)

  expect((await remove(admin, trial)).status).toBe(200)
  expect(await rows()).toEqual({ shifts: 1, visits: 0, visit_exits: 0, visit_stays: 0, incidents: 0, incident_updates: 0, files: 0 })
  expect(await objects()).toBe(0)
  expect((await call(`/api/admin/posjaga/reports/${trial}`, { cookie: admin })).status).toBe(404)
  expect((await remove(admin, trial)).status).toBe(404)
  expect((await stateOf(sari)).shift?.id).toBe(real)
})

it('undoes what the deleted report did to other reports\' guests and incidents', async () => {
  const { admin, budi, sari } = await world()
  const real = await startShift(sari)
  const visit = arrive(real), event = incident(real)
  await done(sari, visit, event, progress(real, event.payload.id, 'handled'))
  const trial = await startShift(budi)
  await done(budi, ...fill(trial), exit(trial, visit.payload.id, 4), progress(trial, event.payload.id, 'closed'), submit(trial))
  expect((await incidentOf(admin, event.payload.id)).status).toBe('closed')

  expect((await remove(admin, trial)).status).toBe(200)
  const guests = await get<{ items: Guest[] }>(admin, '/api/admin/posjaga/guests')
  expect(guests.items.map((guest) => [guest.id, guest.remaining])).toEqual([[visit.payload.id, 4]])
  expect(await incidentOf(admin, event.payload.id)).toMatchObject({ status: 'handled', updates: [{ status: 'handled' }] } satisfies Partial<Record<keyof Incident, unknown>>)
})

it('does not delete a running shift, and only admins delete', async () => {
  const { admin, budi } = await world()
  const shift = await startShift(budi)
  expect((await remove(admin, shift)).status).toBe(404)
  const last = submit(shift)
  await done(budi, ...fill(shift), last)
  expect((await remove(budi.cookie, shift)).status).toBe(403)
  expect((await remove(admin, shift)).status).toBe(200)
  // A late repeat of the phone's last message does not bring it back.
  expect(await sync(budi, last)).toMatchObject([{ ok: true }])
  expect((await rows()).shifts).toBe(0)
})
