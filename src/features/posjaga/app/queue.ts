// The officer's outbox, without a browser: what it holds, what the screen shows while it waits, and what goes when an
// entry is discarded. Storage is app/store.ts, sending is app/send.ts.
import { statusAfter, type FileInput, type Guest, type Incident, type OfficerState, type Op, type Shift } from '../contract'

/**
 * One operation waiting on the device. `sent`: the server applied it, but the snapshot does not show it yet.
 * `failed`: the server refused it; only the officer decides what happens next.
 */
export type QueuedOp = { seq: number; userId: number; op: Op; status: 'pending' | 'sent' | 'failed'; error?: string; createdAt: number }
export type QueuedFile = { id: string; userId: number; input: FileInput; blob: Blob; thumb: Blob | null; createdAt: number; error?: string }
/** A queued file without its content, for lists. */
export type FileEntry = Omit<QueuedFile, 'blob' | 'thumb'>

/** The shift an operation belongs to. */
export const shiftOf = (op: Op) => (op.type === 'shift.start' ? op.payload.id : op.payload.shift_id)

/** What the officer sees. `closing`: shifts closed on this device whose report the server does not have yet. */
export type View = Omit<OfficerState, 'shift'> & { shift: Shift | null; closing: Shift[] }

/**
 * The snapshot with the waiting operations applied. Refused ones are left out, so discarding one changes nothing else on
 * screen. An operation the snapshot already shows (its answer was lost) is not applied twice.
 */
export function replay(snapshot: OfficerState, queue: readonly Pick<QueuedOp, 'op' | 'status'>[], files: readonly FileEntry[] = []): View {
  let { shift, guests, incidents } = snapshot
  const closing: Shift[] = []
  const of = (owner: string, kind: 'photo' | 'audio') => files.filter((file) => file.input.owner_id === owner && file.input.kind === kind).map((file) => file.id)
  const has = (list: { id: string }[], id: string) => list.some((item) => item.id === id)
  const visit = (id: string, change: (guest: Guest) => Guest) => { guests = guests.map((guest) => (guest.id === id ? change(guest) : guest)) }

  for (const { op, status } of queue) {
    if (status === 'failed') continue
    if (op.type === 'shift.start') {
      const { id, slot, started_at } = op.payload
      if (shift?.id === id) continue
      shift = { id, slot_id: slot.id, slot_name: slot.name, starts: slot.starts, ends: slot.ends, started_at, status: 'draft', submitted_at: null, data: {} }
      // What an earlier shift touched leaves the list; what is still open carries over.
      guests = guests.filter((guest) => guest.remaining > 0)
      incidents = incidents.filter((incident) => incident.status !== 'closed')
      continue
    }
    if (shift?.id !== op.payload.shift_id) continue
    switch (op.type) {
      case 'section.save':
        shift = { ...shift, data: { ...shift.data, [op.payload.section]: op.payload.value } }
        break
      case 'shift.submit':
        closing.push({ ...shift, submitted_at: op.payload.submitted_at })
        shift = null
        break
      case 'guest.arrive': {
        const { id, ...fields } = op.payload
        if (!has(guests, id)) guests = [{ id, ...fields, remaining: fields.people, exits: [], stays: [], photos: [] }, ...guests]
        break
      }
      case 'guest.exit': {
        const { visit_id, ...exit } = op.payload
        visit(visit_id, (guest) => has(guest.exits, exit.id) ? guest : { ...guest, remaining: guest.remaining - exit.people, exits: [...guest.exits, exit] })
        break
      }
      case 'guest.overnight': {
        const { visit_id, ...stay } = op.payload
        visit(visit_id, (guest) => has(guest.stays, stay.id) || guest.overnight === stay.overnight ? guest : { ...guest, overnight: stay.overnight, stays: [...guest.stays, stay] })
        break
      }
      case 'incident.record': {
        const { id, shift_id, occurred_at, place, description, lat, lng, update } = op.payload
        if (has(incidents, id)) break
        const updates = update ? [{ ...update, shift_id, photos: [] }] : []
        incidents = [{ id, shift_id, occurred_at, place, description, lat, lng, status: update ? update.status : 'new', updates, photos: [], audio: [] }, ...incidents]
        break
      }
      case 'incident.update': {
        const { incident_id, ...update } = op.payload
        incidents = incidents.map((incident): Incident => incident.id !== incident_id || has(incident.updates, update.id) ? incident
          : { ...incident, status: statusAfter(incident.status, update.status), updates: [...incident.updates, { ...update, photos: [] }] })
        break
      }
    }
  }
  if (files.length) {
    const photos = (id: string, shown: string[]) => [...new Set([...shown, ...of(id, 'photo')])]
    guests = guests.map((guest) => ({ ...guest, photos: photos(guest.id, guest.photos) }))
    incidents = incidents.map((incident) => ({
      ...incident, photos: photos(incident.id, incident.photos), audio: [...new Set([...incident.audio, ...of(incident.id, 'audio')])],
      updates: incident.updates.map((update) => ({ ...update, photos: photos(update.id, update.photos) })),
    }))
  }
  return { ...snapshot, shift, closing, guests, incidents }
}

/** The records an operation makes, which files and later operations may belong to. */
function madeBy(op: Op): string[] {
  if (op.type === 'shift.start' || op.type === 'guest.arrive') return [op.payload.id]
  if (op.type === 'incident.record') return [op.payload.id, ...(op.payload.update ? [op.payload.update.id] : [])]
  return op.type === 'incident.update' ? [op.payload.id] : []
}

/** The operation and everything that cannot exist without it: what discarding it discards. */
export function dependents(queue: readonly QueuedOp[], files: readonly FileEntry[], first: QueuedOp): { ops: QueuedOp[]; files: FileEntry[] } {
  const records = new Set(madeBy(first.op))
  const ops = queue.filter((entry) => {
    if (entry.seq === first.seq) return true
    if (entry.seq < first.seq) return false
    const payload = entry.op.payload as { shift_id?: string; visit_id?: string; incident_id?: string }
    const needs = [payload.shift_id, payload.visit_id, payload.incident_id].some((id) => id !== undefined && records.has(id))
    if (needs) madeBy(entry.op).forEach((id) => records.add(id))
    return needs
  })
  return { ops, files: files.filter((file) => records.has(file.input.owner_id) || records.has(file.input.shift_id)) }
}

const NOUN: Record<Op['type'], string> = {
  'shift.start': 'Mulai shift', 'section.save': 'Isian laporan', 'shift.submit': 'Kirim laporan', 'guest.arrive': 'Tamu masuk',
  'guest.exit': 'Tamu keluar', 'guest.overnight': 'Status menginap', 'incident.record': 'Kejadian', 'incident.update': 'Perkembangan kejadian',
}
/** What an entry is, in a few words: "Tamu keluar: Pak Hasan, 2 orang". */
export function describeOp(op: Op, guests: readonly Guest[], incidents: readonly Incident[], queue: readonly QueuedOp[] = []): string {
  const guest = (id: string) => guests.find((item) => item.id === id)?.name
    ?? queue.flatMap((entry) => (entry.op.type === 'guest.arrive' && entry.op.payload.id === id ? [entry.op.payload.name] : []))[0] ?? 'tamu'
  const detail = (() => {
    switch (op.type) {
      case 'shift.start': return op.payload.slot.name
      case 'section.save': return { a: 'kondisi pos', b: 'patroli', e: 'kerusakan dan temuan' }[op.payload.section]
      case 'shift.submit': return ''
      case 'guest.arrive': return `${op.payload.name}, ${op.payload.people} orang`
      case 'guest.exit': return `${guest(op.payload.visit_id)}, ${op.payload.people} orang`
      case 'guest.overnight': return `${guest(op.payload.visit_id)}, ${op.payload.overnight ? 'menginap' : 'tidak menginap'}`
      case 'incident.record': return `${op.payload.description.slice(0, 60)} (${op.payload.place})`
      case 'incident.update': return incidents.find((item) => item.id === op.payload.incident_id)?.place ?? ''
    }
  })()
  return detail ? `${NOUN[op.type]}: ${detail}` : NOUN[op.type]
}
