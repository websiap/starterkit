// Helpers for this plugin's tests.
import { accountSession, bootstrapAdmin, call } from '../../../tests/helpers'
import type { Activity, Conditions, Incident, OfficerState, OpPayloads, OpResult, OpType } from './contract'

export const id = () => crypto.randomUUID()
export const at = (offset = 0) => Math.floor(Date.now() / 1000) + offset
export const GOOD: Conditions = { surroundings: 0, gate: 0, fence: 0, lighting: 0, post: 0, equipment: 0 }
export const SLOT = { id: 'pagi', name: 'Pagi', starts: '06:00', ends: '14:00' }
export const activity = (more: Partial<Activity> = {}): Activity => ({ id: id(), key: 'patrol', date: '2026-12-14', time: '08:00', result: 'safe', note: '', ...more })

export const op = <T extends OpType>(type: T, payload: OpPayloads[T], op_id = id()) => ({ op_id, type, payload })
export type Session = { cookie: string; userId: number }

export async function officer(admin: string, name: string): Promise<Session> {
  const cookie = await accountSession(admin, name, 'member')
  const { user } = await (await call('/api/auth/me', { cookie })).json<{ user: { id: number } }>()
  return { cookie, userId: user.id }
}
export async function world() {
  const { cookie: admin } = await bootstrapAdmin()
  return { admin, budi: await officer(admin, 'budi'), sari: await officer(admin, 'sari') }
}
export const sync = async (session: Session, ...ops: unknown[]) => {
  const response = await call('/api/posjaga/sync', { method: 'POST', cookie: session.cookie, body: { user_id: session.userId, ops } })
  if (response.status !== 200) throw new Error(`sync: ${response.status} ${await response.text()}`)
  return (await response.json<{ results: OpResult[] }>()).results
}
/** Sends operations that must all be accepted. */
export async function done(session: Session, ...ops: unknown[]) {
  const refused = (await sync(session, ...ops)).filter((result) => !result.ok)
  if (refused.length) throw new Error(JSON.stringify(refused))
}
export const get = async <T>(cookie: string, path: string) => (await call(path, { cookie })).json<T>()
export const stateOf = (session: Session) => get<OfficerState>(session.cookie, '/api/posjaga/state')
export async function startShift(session: Session, started_at = at(-3600), slot = SLOT) {
  const shift = id()
  await done(session, op('shift.start', { id: shift, slot, started_at, lat: null, lng: null }))
  return shift
}
export const fill = (shift_id: string) => [
  op('section.save', { shift_id, section: 'a', value: GOOD }),
  op('section.save', { shift_id, section: 'e', value: { none: true, damage: '', found: '', reportedTo: '' } }),
]
export const submit = (shift_id: string, submitted_at = at()) => op('shift.submit', { shift_id, submitted_at, lat: -6.2, lng: 106.8 })
export const arrive = (shift_id: string, more: Partial<OpPayloads['guest.arrive']> = {}) =>
  op('guest.arrive', { id: id(), shift_id, type: 'guardian', name: 'Pak Hasan', people: 4, overnight: false, arrived_at: at(-1800), note: '', ...more })
export const exit = (shift_id: string, visit_id: string, people: number, more: Partial<OpPayloads['guest.exit']> = {}) =>
  op('guest.exit', { id: id(), visit_id, shift_id, people, exited_at: at(-60), note: '', ...more })
export const incident = (shift_id: string, more: Partial<OpPayloads['incident.record']> = {}) =>
  op('incident.record', { id: id(), shift_id, occurred_at: at(-600), place: 'Gerbang utama', description: 'Ada keributan', lat: null, lng: null, ...more })
export const progress = (shift_id: string, incident_id: string, status: 'handled' | 'closed', note = '') =>
  op('incident.update', { id: id(), incident_id, shift_id, status, note, changed_at: at(-30) })
export const incidentOf = (admin: string, incidentId: string) => get<Incident>(admin, `/api/admin/posjaga/incidents/${incidentId}`)
