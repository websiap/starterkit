// What the browser and the server share: words, limits, the shapes of records, and the check of every operation.
// Pure: no React, Hono, database, or `cloudflare:*` imports.

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const MAX_OPS = 50
/** Below the starter's 512 KB limit for a JSON request. */
export const MAX_BATCH_BYTES = 400 * 1024
export const MAX_SECTION_BYTES = 64 * 1024
export const MAX_PHOTOS = 3
export const MAX_PHOTO_BYTES = 3 * 1024 * 1024
export const MAX_THUMB_BYTES = 300 * 1024
export const MAX_AUDIO_BYTES = 10 * 1024 * 1024
export const MAX_AUDIO_SECONDS = 600
const MAX_TIME = 253402300799
const MAX_FUTURE = 5 * 60
const MAX_BEFORE_SHIFT = 7 * 24 * 3600

// Schedule ---------------------------------------------------------------------------------------------------------

/** One shift of the schedule. Times are `HH:MM`; `ends <= starts` means it ends the next day. */
export type Slot = { id: string; name: string; starts: string; ends: string }

export const DEFAULT_SCHEDULE: Slot[] = [
  { id: 'pagi', name: 'Pagi', starts: '06:00', ends: '14:00' },
  { id: 'siang', name: 'Siang', starts: '14:00', ends: '22:00' },
  { id: 'malam', name: 'Malam', starts: '22:00', ends: '06:00' },
]

export const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))

/** Minutes after the slot's start at which `minute` falls, or null outside the slot. */
function offsetIn(slot: Slot, minute: number): number | null {
  const start = toMinutes(slot.starts)
  const length = (toMinutes(slot.ends) - start + 1440) % 1440 || 1440
  const offset = (minute - start + 1440) % 1440
  return offset < length ? offset : null
}

/** The slot running at `date`, or the next one to start when none is. */
export function slotAt(schedule: Slot[], date: Date): Slot | null {
  const minute = date.getHours() * 60 + date.getMinutes()
  const wait = (slot: Slot) => (toMinutes(slot.starts) - minute + 1440) % 1440
  return schedule.find((slot) => offsetIn(slot, minute) !== null) ?? [...schedule].sort((a, b) => wait(a) - wait(b))[0] ?? null
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const CONTROL = /[\x00-\x1f\x7f]/

/** `ends` equal to `starts` is a whole day. */
export function checkSlot(input: unknown): Slot | string {
  const { id, name, starts, ends } = record(input)
  if (typeof id !== 'string' || !/^[a-z0-9-]{1,40}$/.test(id)) return 'ID shift tidak valid.'
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 30 || CONTROL.test(name)) return 'Nama shift wajib diisi, paling banyak 30 karakter.'
  const label = name.trim()
  if (typeof starts !== 'string' || !TIME.test(starts)) return `Jam mulai shift ${label} tidak valid.`
  if (typeof ends !== 'string' || !TIME.test(ends)) return `Jam selesai shift ${label} tidak valid.`
  return { id, name: label, starts, ends }
}

const byStart = (a: Slot, b: Slot) => toMinutes(a.starts) - toMinutes(b.starts)

/** The slots, in the order given, each ending where the next one of the day starts: the post is never unguarded. */
export function connect(slots: Slot[]): Slot[] {
  const day = [...slots].sort(byStart)
  return slots.map((slot) => ({ ...slot, ends: day[(day.indexOf(slot) + 1) % day.length]!.starts }))
}

/** The most slots `splitDay` makes; more can only be found in a schedule saved another way. */
export const MAX_SPLIT = 4
const SPLIT_NAMES = [['Harian'], ['Pagi', 'Malam'], ['Pagi', 'Siang', 'Malam'], ['Pagi', 'Siang', 'Malam', 'Dini hari']]
/** A day in `count` (1 to 4) equal slots, the first one given starting at `starts`. Names follow the time of day, which begins at 04:00. */
export function splitDay(count: number, starts: string): Slot[] {
  const times = Array.from({ length: count }, (_, index) => (toMinutes(starts) + (index * 1440) / count) % 1440)
  const sinceDawn = (minute: number) => (minute - 240 + 1440) % 1440
  const day = [...times].sort((a, b) => sinceDawn(a) - sinceDawn(b))
  const two = (value: number) => String(value).padStart(2, '0')
  return connect(times.map((minute) => {
    const name = SPLIT_NAMES[count - 1]![day.indexOf(minute)]!
    // An id from the name: reports of "Pagi" stay together in the filter when the schedule is split anew.
    return { id: name.toLowerCase().replace(' ', '-'), name, starts: `${two(Math.floor(minute / 60))}:${two(minute % 60)}`, ends: '' }
  }))
}

/** A whole schedule: 1–6 slots with their own ids and names that follow each other for 24 hours, ordered by start. */
export function checkSchedule(input: unknown): Slot[] | string {
  if (!Array.isArray(input) || !input.length) return 'Jadwal minimal berisi 1 shift.'
  if (input.length > 6) return 'Jadwal maksimal 6 shift.'
  const slots: Slot[] = []
  for (const raw of input) {
    const slot = checkSlot(raw)
    if (typeof slot === 'string') return slot
    if (slots.some((other) => other.id === slot.id)) return 'ID shift tidak boleh sama.'
    if (slots.some((other) => other.name.toLowerCase() === slot.name.toLowerCase())) return `Nama shift ${slot.name} dipakai dua kali.`
    const twin = slots.find((other) => other.starts === slot.starts)
    if (twin) return `Shift ${twin.name} dan ${slot.name} punya jam mulai yang sama.`
    slots.push(slot)
  }
  slots.sort(byStart)
  const gap = connect(slots).findIndex((slot, index) => slot.ends !== slots[index]!.ends)
  if (gap !== -1) return `Jadwal harus menyambung 24 jam. Shift ${slots[gap]!.name} harus selesai saat shift ${slots[(gap + 1) % slots.length]!.name} mulai.`
  return slots
}

// Report sections --------------------------------------------------------------------------------------------------

/** Section A: the condition of the post. The stored value is the index of the choice: 0 good, 1 a problem. */
export const CONDITIONS = [
  { key: 'surroundings', label: 'Lingkungan pondok', choices: ['Aman', 'Ada gangguan'] },
  { key: 'gate', label: 'Gerbang', choices: ['Baik', 'Perlu perhatian'] },
  { key: 'fence', label: 'Pagar', choices: ['Baik', 'Rusak'] },
  { key: 'lighting', label: 'Penerangan', choices: ['Baik', 'Bermasalah'] },
  { key: 'post', label: 'Pos satpam', choices: ['Baik', 'Bermasalah'] },
  { key: 'equipment', label: 'Sarana keamanan', choices: ['Lengkap', 'Ada kekurangan'] },
] as const
export type ConditionKey = (typeof CONDITIONS)[number]['key']
export type Conditions = Record<ConditionKey, 0 | 1>

export const ACTIVITIES = [
  { key: 'patrol', label: 'Patroli lingkungan', short: 'Keliling pondok' },
  { key: 'gate', label: 'Pemeriksaan gerbang', short: 'Cek gerbang' },
  { key: 'access', label: 'Pemeriksaan keluar-masuk', short: 'Cek keluar-masuk' },
  { key: 'monitoring', label: 'Pemantauan area pondok', short: 'Pantau area' },
  { key: 'event', label: 'Pengamanan kegiatan', short: 'Jaga kegiatan' },
] as const
export type ActivityKey = (typeof ACTIVITIES)[number]['key']
/** Section B: one activity, at the officer's local date and time. */
export type Activity = { id: string; key: ActivityKey; date: string; time: string; result: 'safe' | 'finding'; note: string }
export const activityLabel = (key: ActivityKey) => ACTIVITIES.find((item) => item.key === key)?.label ?? key

/** Section E: damage and findings, or none. */
export type Findings = { none: boolean; damage: string; found: string; reportedTo: string }

export type Sections = { a?: Conditions | null; b?: Activity[] | null; e?: Findings | null }
export type SectionKey = keyof Sections

const text = (value: unknown, max: number): string | null => (typeof value === 'string' && value.trim().length <= max ? value.trim() : null)

export function checkActivity(input: unknown): Activity | string {
  const { id, key, date, time, result, note } = record(input)
  if (typeof id !== 'string' || !UUID.test(id)) return 'ID aktivitas tidak valid.'
  if (!ACTIVITIES.some((item) => item.key === key)) return 'Pilih jenis kegiatan.'
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) return 'Tanggal tidak valid.'
  if (typeof time !== 'string' || !TIME.test(time)) return 'Jam tidak valid.'
  if (result !== 'safe' && result !== 'finding') return 'Pilih hasil kegiatan.'
  const clean = text(note ?? '', 1000)
  if (clean === null) return 'Keterangan maksimal 1.000 karakter.'
  if (result === 'finding' && !clean) return 'Tulis apa yang ditemukan.'
  return { id, key: key as ActivityKey, date, time, result, note: clean }
}

export type ActivityDraft = Pick<Activity, 'key' | 'result' | 'note'>
/** Activities done in one round: one record each, at the same time. The message names the activity that needs attention. */
export function checkActivities(drafts: ActivityDraft[], when: Pick<Activity, 'date' | 'time'>): Activity[] | string {
  if (!drafts.length) return 'Pilih minimal satu kegiatan.'
  if (!TIME.test(when.time)) return 'Jam tidak valid.'
  const list: Activity[] = []
  for (const draft of drafts) {
    const activity = checkActivity({ ...draft, ...when, id: crypto.randomUUID() })
    if (typeof activity === 'string') return drafts.length > 1 ? `${ACTIVITIES.find((item) => item.key === draft.key)?.short}: ${activity}` : activity
    list.push(activity)
  }
  return list
}

export function checkSection<K extends SectionKey>(section: K, value: unknown): { value: Sections[K] | null } | string {
  const ok = (clean: unknown) => ({ value: clean as Sections[K] })
  if (value === null) return ok(null)
  if (section === 'a') {
    const input = record(value)
    if (CONDITIONS.some(({ key }) => input[key] !== 0 && input[key] !== 1)) return 'Kondisi pos belum lengkap.'
    return ok(Object.fromEntries(CONDITIONS.map(({ key }) => [key, input[key]])))
  }
  if (section === 'b') {
    if (!Array.isArray(value)) return 'Daftar aktivitas tidak valid.'
    const list: Activity[] = []
    for (const raw of value) {
      const activity = checkActivity(raw)
      if (typeof activity === 'string') return activity
      list.push(activity)
    }
    return new TextEncoder().encode(JSON.stringify(list)).length > MAX_SECTION_BYTES ? 'Daftar aktivitas terlalu besar.' : ok(list)
  }
  const { none, damage, found, reportedTo } = record(value)
  if (none === true) return ok({ none: true, damage: '', found: '', reportedTo: '' })
  const clean = { none: false, damage: text(damage ?? '', 1000), found: text(found ?? '', 1000), reportedTo: text(reportedTo ?? '', 200) }
  if (clean.damage === null || clean.found === null || clean.reportedTo === null) return 'Keterangan temuan terlalu panjang.'
  if (!clean.damage && !clean.found) return 'Isi kerusakan atau temuan.'
  return ok(clean)
}

// Records ----------------------------------------------------------------------------------------------------------

export type GuestType = 'guardian' | 'external'
export const GUEST_TYPES: Record<GuestType, string> = { guardian: 'Wali santri', external: 'Pihak luar / instansi' }

/** `shift_id` null: recorded by an admin. `officer` is filled by the server; a pending record has none yet. */
export type GuestExit = { id: string; shift_id: string | null; officer?: string; people: number; exited_at: number; note: string }
export type GuestStay = { id: string; shift_id: string | null; officer?: string; overnight: boolean; changed_at: number }
export type Guest = {
  id: string; shift_id: string; user_id?: number; officer?: string; type: GuestType; name: string; people: number
  overnight: boolean; arrived_at: number; note: string; remaining: number
  /** Oldest first. */
  exits: GuestExit[]; stays: GuestStay[]
  /** Photo ids, oldest first. */
  photos: string[]
}

export type IncidentStatus = 'new' | 'handled' | 'closed'
export type UpdateStatus = Exclude<IncidentStatus, 'new'>
export const INCIDENT_STATUS: Record<IncidentStatus, string> = { new: 'Baru', handled: 'Ditangani', closed: 'Selesai' }
export type IncidentUpdate = { id: string; shift_id: string | null; officer?: string; status: UpdateStatus; note: string; changed_at: number; photos: string[] }
export type Incident = {
  id: string; shift_id: string; shift_name?: string; user_id?: number; officer?: string; occurred_at: number; place: string; description: string
  status: IncidentStatus; lat: number | null; lng: number | null
  /** Oldest first. */
  updates: IncidentUpdate[]
  photos: string[]; audio: string[]
}

const RANK: Record<IncidentStatus, number> = { new: 0, handled: 1, closed: 2 }
/** The status after an update: it only moves forward, so a late update changes nothing. */
export const statusAfter = (from: IncidentStatus, to: UpdateStatus): IncidentStatus => (RANK[to] > RANK[from] ? to : from)

/** The places used most recently, each once, for quick picks. */
export function recentPlaces(incidents: Incident[], count = 5): string[] {
  const places = new Map<string, string>()
  for (const { place } of [...incidents].sort((a, b) => b.occurred_at - a.occurred_at)) {
    if (!places.has(place.toLowerCase())) places.set(place.toLowerCase(), place)
  }
  return [...places.values()].slice(0, count)
}

/** An open or submitted shift. The slot's name and hours are copied when it starts and never change. */
export type Shift = {
  id: string; slot_id: string; slot_name: string; starts: string; ends: string; started_at: number
  status: 'draft' | 'submitted'; submitted_at: number | null; data: Sections
}

/** What an officer's device keeps: the last answer of `GET /api/posjaga/state`. */
export type OfficerState = { institution: string; schedule: Slot[]; shift: Shift | null; guests: Guest[]; incidents: Incident[] }

export type ReportSummary = {
  id: string; officer: string; slot_name: string; starts: string; ends: string; started_at: number; submitted_at: number
  visits: number; incidents: number; activities: number; problems: boolean
}
export type Report = Shift & {
  submitted_at: number; received_at: number; officer: string; institution: string
  start_lat: number | null; start_lng: number | null; submit_lat: number | null; submit_lng: number | null
  guests: Guest[]; incidents: Incident[]
}
export type OnDuty = { id: string; officer: string; slot_name: string; starts: string; ends: string; started_at: number }
export type Overview = { incidents: Incident[]; onDuty: OnDuty[]; today: { reports: number; visits: number; incidents: number }; inside: number }
export type FilterOptions = { officers: { id: number; name: string }[]; slots: { id: string; name: string }[] }

// Operations -------------------------------------------------------------------------------------------------------

export type Place = { lat: number | null; lng: number | null }
export type UpdateInput = { id: string; status: UpdateStatus; note: string; changed_at: number }
export type ExitInput = { id: string; visit_id: string; people: number; exited_at: number; note: string }
export type OpPayloads = {
  'shift.start': { id: string; slot: Slot; started_at: number } & Place
  'section.save': { shift_id: string; section: SectionKey; value: Sections[SectionKey] }
  'shift.submit': { shift_id: string; submitted_at: number } & Place
  'guest.arrive': { id: string; shift_id: string; type: GuestType; name: string; people: number; overnight: boolean; arrived_at: number; note: string }
  'guest.exit': ExitInput & { shift_id: string }
  'guest.overnight': { id: string; visit_id: string; shift_id: string; overnight: boolean; changed_at: number }
  'incident.record': { id: string; shift_id: string; occurred_at: number; place: string; description: string; update?: UpdateInput } & Place
  'incident.update': UpdateInput & { incident_id: string; shift_id: string }
}
export type OpType = keyof OpPayloads
/** One write of an officer. Made on the device, applied once by the server. */
export type Op = { [T in OpType]: { op_id: string; type: T; payload: OpPayloads[T] } }[OpType]
export type OpResult = { op_id: string; ok: true } | { op_id: string; ok: false; error: string }

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
}
const isId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value)
export const isTime = (value: unknown): value is number => Number.isInteger(value) && (value as number) > 0 && (value as number) <= MAX_TIME
const isPeople = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 10_000
const coordinate = (value: unknown, max: number): number | null | undefined =>
  value == null ? null : typeof value === 'number' && Math.abs(value) <= max ? value : undefined

const NOTE = 'Catatan maksimal 1.000 karakter.'

export function checkUpdate(input: unknown): UpdateInput | string {
  const { id, status, note, changed_at } = record(input)
  if (!isId(id)) return 'ID perkembangan tidak valid.'
  if (status !== 'handled' && status !== 'closed') return 'Pilih status Ditangani atau Selesai.'
  const clean = text(note ?? '', 1000)
  if (clean === null) return NOTE
  if (!isTime(changed_at)) return 'Waktu perkembangan tidak valid.'
  return { id, status, note: clean, changed_at }
}

export function checkExit(input: unknown): ExitInput | string {
  const { id, visit_id, people, exited_at, note } = record(input)
  if (!isId(id) || !isId(visit_id)) return 'ID tamu tidak valid.'
  if (!isPeople(people)) return 'Jumlah orang minimal 1.'
  if (!isTime(exited_at)) return 'Waktu keluar tidak valid.'
  const clean = text(note ?? '', 1000)
  return clean === null ? NOTE : { id, visit_id, people, exited_at, note: clean }
}

/** The place, description, and time of an incident; `limits` adds the check against the clock and the shift. */
export function checkIncident(input: unknown, limits?: { now: number; shiftStartedAt: number }): { place: string; description: string; occurred_at: number } | string {
  const fields = record(input)
  const place = text(fields.place, 200)
  const description = text(fields.description, 2000)
  if (!place) return 'Lokasi wajib diisi, paling banyak 200 karakter.'
  if (!description) return 'Apa yang terjadi wajib diisi, paling banyak 2.000 karakter.'
  if (!isTime(fields.occurred_at)) return 'Waktu kejadian tidak valid.'
  if (limits && fields.occurred_at > limits.now + MAX_FUTURE) return 'Waktu kejadian tidak boleh di masa depan.'
  if (limits && fields.occurred_at < limits.shiftStartedAt - MAX_BEFORE_SHIFT) return 'Waktu kejadian terlalu jauh sebelum shift dimulai.'
  return { place, description, occurred_at: fields.occurred_at }
}

/** A name and number of people, for the arrival form and the operation. */
export function checkGuest(input: unknown): { type: GuestType; name: string; people: number; overnight: boolean; arrived_at: number; note: string } | string {
  const { type, name, people, overnight, arrived_at, note } = record(input)
  if (type !== 'guardian' && type !== 'external') return 'Pilih jenis tamu.'
  const cleanName = text(name, 120)
  if (!cleanName) return 'Nama tamu wajib diisi, paling banyak 120 karakter.'
  if (!isPeople(people)) return 'Jumlah orang harus 1 sampai 10.000.'
  if (typeof overnight !== 'boolean') return 'Pilih menginap atau tidak.'
  if (!isTime(arrived_at)) return 'Waktu datang tidak valid.'
  const cleanNote = text(note ?? '', 1000)
  return cleanNote === null ? NOTE : { type, name: cleanName, people, overnight, arrived_at, note: cleanNote }
}

/** Checks one operation as received. Returns the operation with only its known fields, or why it is refused. */
export function checkOp(raw: unknown): Op | string {
  const { op_id, type, payload } = record(raw)
  if (!isId(op_id)) return 'ID operasi tidak valid.'
  const p = record(payload)
  const lat = coordinate(p.lat, 90)
  const lng = coordinate(p.lng, 180)
  if (lat === undefined || lng === undefined) return 'Lokasi GPS tidak valid.'
  if (type !== 'shift.start' && !isId(p.shift_id)) return 'ID shift tidak valid.'
  const shift_id = p.shift_id as string
  switch (type as OpType) {
    case 'shift.start': {
      if (!isId(p.id)) return 'ID shift tidak valid.'
      const slot = checkSlot(p.slot)
      if (typeof slot === 'string') return slot
      return isTime(p.started_at) ? { op_id, type: 'shift.start', payload: { id: p.id, slot, started_at: p.started_at, lat, lng } } : 'Waktu mulai tidak valid.'
    }
    case 'section.save': {
      if (p.section !== 'a' && p.section !== 'b' && p.section !== 'e') return 'Bagian laporan tidak dikenal.'
      const checked = checkSection(p.section, p.value ?? null)
      return typeof checked === 'string' ? checked : { op_id, type: 'section.save', payload: { shift_id, section: p.section, value: checked.value } }
    }
    case 'shift.submit':
      return isTime(p.submitted_at) ? { op_id, type: 'shift.submit', payload: { shift_id, submitted_at: p.submitted_at, lat, lng } } : 'Waktu kirim tidak valid.'
    case 'guest.arrive': {
      const guest = checkGuest(p)
      if (!isId(p.id)) return 'ID tamu tidak valid.'
      return typeof guest === 'string' ? guest : { op_id, type: 'guest.arrive', payload: { id: p.id, shift_id, ...guest } }
    }
    case 'guest.exit': {
      const exit = checkExit(p)
      return typeof exit === 'string' ? exit : { op_id, type: 'guest.exit', payload: { ...exit, shift_id } }
    }
    case 'guest.overnight':
      if (!isId(p.id) || !isId(p.visit_id)) return 'ID tamu tidak valid.'
      if (typeof p.overnight !== 'boolean' || !isTime(p.changed_at)) return 'Perubahan menginap tidak valid.'
      return { op_id, type: 'guest.overnight', payload: { id: p.id, visit_id: p.visit_id, shift_id, overnight: p.overnight, changed_at: p.changed_at } }
    case 'incident.record': {
      const fields = checkIncident(p)
      if (!isId(p.id)) return 'ID kejadian tidak valid.'
      if (typeof fields === 'string') return fields
      const update = p.update == null ? undefined : checkUpdate(p.update)
      if (typeof update === 'string') return update
      return { op_id, type: 'incident.record', payload: { id: p.id, shift_id, ...fields, lat, lng, ...(update ? { update } : {}) } }
    }
    case 'incident.update': {
      const update = checkUpdate(p)
      if (!isId(p.incident_id)) return 'ID kejadian tidak valid.'
      return typeof update === 'string' ? update : { op_id, type: 'incident.update', payload: { ...update, incident_id: p.incident_id, shift_id } }
    }
    default:
      return 'Jenis operasi tidak dikenal.'
  }
}

/** What a closing shift still lacks, or null when it may be submitted. */
export const missingToClose = (data: Sections): string | null =>
  !data.a ? 'Kondisi pos belum diisi.' : !data.e ? 'Pertanyaan kerusakan dan temuan belum dijawab.' : null

// Files ------------------------------------------------------------------------------------------------------------

export type FileOwner = 'visit' | 'incident' | 'incident_update'
export type FileInput = { id: string; shift_id: string; kind: 'photo' | 'audio'; owner_type: FileOwner; owner_id: string }
export const isFileOwner = (value: unknown): value is FileOwner => value === 'visit' || value === 'incident' || value === 'incident_update'
