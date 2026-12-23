// Shared by routes, server code, and the browser: types and input parsing. No React, Hono, or database imports.

/** The admin is the starter's `admin`; the others are members with a `bukuwarga_staff` row (SPEC 2). */
export const STAFF_ROLES = ['ketua', 'bendahara', 'sekretaris', 'pengawas'] as const
export type StaffRole = (typeof STAFF_ROLES)[number]
export type Role = 'admin' | StaffRole
export const ROLE_LABEL: Record<Role, string> = { admin: 'Admin', ketua: 'Ketua', bendahara: 'Bendahara', sekretaris: 'Sekretaris', pengawas: 'Pengawas' }

/** What a role may see, and what it may change (SPEC 2). The server decides with this; the browser hides with it. */
export type Area = 'houses' | 'codes' | 'dues' | 'cash' | 'proofs' | 'letters' | 'news' | 'ronda' | 'history'
export type Right = 'houses' | 'codes' | 'dues' | 'cash' | 'proofs' | 'letters' | 'decideLetters' | 'news' | 'ronda' | 'admin'

const ALL: Area[] = ['houses', 'codes', 'dues', 'cash', 'proofs', 'letters', 'news', 'ronda', 'history']
const without = (...areas: Area[]) => ALL.filter(area => !areas.includes(area))
export const SEES: Record<Role, readonly Area[]> = {
  admin: ALL,
  ketua: without('codes'),
  bendahara: without('letters'),
  sekretaris: without('proofs', 'codes'),
  pengawas: ['dues', 'cash', 'history'],
}
export const CHANGES: Record<Role, readonly Right[]> = {
  admin: ['houses', 'codes', 'dues', 'cash', 'proofs', 'letters', 'decideLetters', 'news', 'ronda', 'admin'],
  ketua: ['houses', 'news', 'letters', 'decideLetters', 'ronda'],
  bendahara: ['dues', 'cash', 'proofs', 'codes'],
  sekretaris: ['houses', 'news', 'letters', 'ronda'],
  pengawas: [],
}

/** What the browser learns about the signed-in account. It only hides things; every RPC resolves the actor again. */
export type Me = { role: Role | null; name: string; today: string; community: Community }
export type Community = { name: string; type: 'RT' | 'RW'; address: string }

// ---------- Errors ----------

export type AppError = { error: string; status: 400 | 401 | 403 | 404 | 409 | 413 | 415 | 429; errors?: Record<string, string> }
export const isError = (value: unknown): value is AppError => !!value && typeof value === 'object' && 'error' in value && 'status' in value
export const invalid = (error: string, errors?: Record<string, string>): AppError => ({ error, status: 400, ...(errors ? { errors } : {}) })
export const conflict = (error: string): AppError => ({ error, status: 409 })
export const notFound = (what: string): AppError => ({ error: `${what} tidak ditemukan.`, status: 404 })
export const FORBIDDEN: AppError = { error: 'Anda tidak punya akses untuk tindakan ini.', status: 403 }
export const HIDDEN: AppError = { error: 'Data tidak ditemukan.', status: 404 }
export const NO_ROLE: AppError = { error: 'Akun Anda belum diberi peran.', status: 403 }

// ---------- Parsing ----------

export function parseId(value: unknown): number | null {
  const number = typeof value === 'string' && /^[1-9]\d{0,14}$/.test(value) ? Number(value) : typeof value === 'number' ? value : NaN
  return Number.isSafeInteger(number) && number > 0 ? number : null
}
export const asRecord = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
/** A trimmed string of 1..max characters (0..max with `optional`), else null. */
export function text(value: unknown, max: number, optional = false): string | null {
  if (typeof value !== 'string') return optional && (value === undefined || value === null) ? '' : null
  const trimmed = value.trim()
  return trimmed.length > max || (!optional && !trimmed) ? null : trimmed
}
/** A calendar date `YYYY-MM-DD` that exists, else null. */
export function dateValue(value: unknown): string | null {
  if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return null
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value ? value : null
}
export const monthValue = (value: unknown): string | null => typeof value === 'string' && /^20\d{2}-(0[1-9]|1[0-2])$/.test(value) ? value : null
/** An amount of rupiah: a whole number from `min`, at most one hundred billion. */
export const amountValue = (value: unknown, min = 0): number | null => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= 100_000_000_000 ? value : null

/** `0812-3456-7890`, `+62 812…`, `812…` → `62812…`; '' stays ''; anything else is null. */
export function phoneValue(value: unknown): string | null {
  if (value === undefined || value === null) return ''
  if (typeof value !== 'string') return null
  const typed = value.trim()
  if (!typed) return ''
  if (!/^[+\d\s().-]+$/.test(typed)) return null
  const digits = typed.replace(/\D/g, '').replace(/^0/, '62').replace(/^8/, '628')
  return /^628\d{7,12}$/.test(digits) ? digits : null
}

// ---------- Dates and amounts for people ----------

export const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember']
export const DAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu']
/** `YYYY-MM` moved by `by` months. */
export function addMonths(month: string, by: number): string {
  const index = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by
  return `${Math.floor(index / 12)}-${String(index % 12 + 1).padStart(2, '0')}`
}
export const addDays = (date: string, by: number) => new Date(Date.parse(`${date}T00:00:00Z`) + by * 86_400_000).toISOString().slice(0, 10)
export const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay()
export const monthName = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`
export const shortMonth = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]!.slice(0, 3)} ${month.slice(2, 4)}`
export const longDate = (date: string) => `${Number(date.slice(8, 10))} ${monthName(date)}`
export const dayDate = (date: string) => `${DAYS[weekdayOf(date)]}, ${longDate(date)}`
/** `Rp1.250.000`, with a minus sign for a negative amount. */
export const rupiah = (amount: number) => `${amount < 0 ? '−' : ''}Rp${String(Math.abs(amount)).replace(/\B(?=(\d{3})+$)/g, '.')}`

// ---------- Houses (SPEC 4) ----------

export type HouseStatus = 'dihuni' | 'kosong'
export type HouseRow = {
  id: number; number: string; rt: string; headName: string; phone: string; status: HouseStatus
  billedFrom: string; archivedAt: string | null
  /** Only for a role that may see codes. */
  code?: string
}
export type Resident = { name: string; relation: string; phone: string }
export type HouseDetail = HouseRow & { residents: Resident[] }
export type HouseInput = { number: string; rt: string; headName: string; phone: string; status: HouseStatus; billedFrom: string | null; /** Only in an import. */ opening: number }

export const HOUSE_NUMBER_TAKEN = 'Nomor rumah sudah dipakai.'
export const BAD_PHONE = 'Nomor WhatsApp tidak valid.'
export const HOUSE_ARCHIVED = 'Rumah ini sudah diarsipkan.'

/** The fields of a house, or the message for each bad one. */
export function parseHouse(value: unknown): HouseInput | { errors: Record<string, string> } {
  const input = asRecord(value), errors: Record<string, string> = {}
  const number = text(input.number, 20), rt = text(input.rt, 10, true), headName = text(input.headName, 100), phone = phoneValue(input.phone)
  if (!number) errors.number = 'Isi nomor rumah, paling banyak 20 karakter.'
  if (rt === null || !/^[A-Za-z0-9-]*$/.test(rt)) errors.rt = 'RT hanya huruf, angka, atau -, paling banyak 10 karakter.'
  if (!headName) errors.headName = 'Isi nama kepala rumah, paling banyak 100 karakter.'
  if (phone === null) errors.phone = BAD_PHONE
  const typed = typeof input.status === 'string' ? input.status.trim().toLowerCase() : ''
  const status = typed === '' ? 'dihuni' : typed
  if (status !== 'dihuni' && status !== 'kosong') errors.status = 'Status harus dihuni atau kosong.'
  const from = input.billedFrom === undefined || input.billedFrom === null || input.billedFrom === '' ? null : monthValue(typeof input.billedFrom === 'string' ? input.billedFrom.trim() : '')
  if (from === null && input.billedFrom) errors.billedFrom = 'Tulis bulan seperti 2026-07.'
  const typedOpening = typeof input.openingArrears === 'string' ? input.openingArrears.trim().replace(/^rp\.?\s*/i, '') : ''
  const opening = /^(\d+|\d{1,3}([.,]\d{3})+)$/.test(typedOpening) ? amountValue(Number(typedOpening.replace(/[.,]/g, ''))) : typedOpening ? null : 0
  if (opening === null) errors.openingArrears = 'Tulis rupiah bulat, misalnya 150000.'
  return Object.keys(errors).length ? { errors } : { opening: opening!, number: number!, rt: rt!.toUpperCase(), headName: headName!, phone: phone!, status: status as HouseStatus, billedFrom: from }
}

export function parseResidents(value: unknown): Resident[] | AppError {
  if (!Array.isArray(value) || value.length > 30) return invalid('Daftar penghuni tidak valid.')
  const rows: Resident[] = []
  for (const item of value) {
    const input = asRecord(item), name = text(input.name, 100), relation = text(input.relation, 40, true), phone = phoneValue(input.phone)
    if (!name) return invalid('Isi nama setiap penghuni.')
    if (relation === null) return invalid('Hubungan paling banyak 40 karakter.')
    if (phone === null) return invalid(BAD_PHONE)
    rows.push({ name, relation, phone })
  }
  return rows
}

// ---------- Staff and history ----------

export type StaffRow = { userId: number; username: string; name: string; active: boolean; role: StaffRole | null }
/** Decides who may read a history row: an area of `SEES`, or `general` for everyone with the history. */
export type AuditArea = 'dues' | 'cash' | 'proofs' | 'letters' | 'codes' | 'general'
export type AuditRow = { id: number; at: string; by: string; action: string; subject: string; before: string; after: string }

// ---------- Dues and payments (SPEC 5) ----------

export type DuesKind = 'monthly' | 'once'
export type Rate = { from: string; amount: number; vacantAmount: number }
export type DuesType = { id: number; name: string; kind: DuesKind; startMonth: string; endMonth: string | null; dueDate: string | null; archived: boolean; rates: Rate[] }
export type Exemption = { id: number; houseId: number; typeId: number; from: string; to: string | null; amount: number; reason: string }
export type CellState = 'belum' | 'sebagian' | 'lunas' | 'bebas'
export const STATE_LABEL: Record<CellState, string> = { belum: 'Belum', sebagian: 'Sebagian', lunas: 'Lunas', bebas: 'Bebas' }
/** A month of one kind of dues for one house. `left` is what can still be paid for it. */
export type Cell = { state: CellState; cost: number; paid: number; left: number }
/** Something a house can pay: opening arrears (`typeId` null), a month, or a one-time type (`month` null). */
export type Item = { typeId: number | null; month: string | null; label: string; left: number }
export type LineInput = { typeId: number | null; month: string | null; amount: number }
export type Method = 'tunai' | 'transfer'
export const METHOD_LABEL: Record<Method, string> = { tunai: 'Tunai', transfer: 'Transfer' }
/** How far a month may be paid ahead (SPEC 5.3). */
export const MAX_AHEAD = 12

export type Grid = {
  types: DuesType[]; typeId: number | null; months: string[]; rts: string[]
  rows: { id: number; number: string; rt: string; headName: string; cells: (Cell | null)[] }[]
  /** Per month: houses settled, out of houses charged. */
  totals: { paid: number; charged: number }[]
}
export type HouseDues = {
  id: number; number: string; headName: string; /** Only for a role that may see houses. */ phone?: string; arrears: number; arrearsItems: Item[]
  opening: { amount: number; paid: number; note: string }; billedFrom: string
  types: { id: number; name: string; cells: { month: string | null; label: string; cell: Cell }[] }[]
  /** In the order money fills them: opening arrears, then the oldest months. */
  payable: Item[]
  /** One-time dues of a later month: filled last, or by hand. */
  later: Item[]
  /** The months after the current one, per monthly type. */
  ahead: { typeId: number; name: string; items: Item[] }[]
  exemptions: (Exemption & { typeName: string })[]
}
export type PaymentRow = { id: number; number: string; token: string; date: string; houseId: number; houseNumber: string; headName: string; method: Method; total: number; voided: boolean; summary: string; /** Only for a role that may see houses. */ phone?: string }
export type Receipt = {
  number: string; date: string; transferDate: string | null; method: Method; total: number; note: string
  house: { number: string; headName: string }; lines: { label: string; amount: number }[]; recordedBy: string
  voided: boolean; voidReason: string; community: Community
}

/** Shares `amount` over `items` in order; `rest` is what found no place. */
export function fill(amount: number, items: readonly Item[]): { lines: LineInput[]; rest: number } {
  const lines: LineInput[] = []
  let rest = amount
  for (const item of items) {
    if (rest <= 0) break
    const part = Math.min(rest, item.left)
    if (part > 0) { lines.push({ typeId: item.typeId, month: item.month, amount: part }); rest -= part }
  }
  return { lines, rest }
}

export const FUTURE_DATE = 'Tanggal tidak boleh di masa depan.'
export const REASON_REQUIRED = 'Alasan wajib diisi.'
export const closedMessage = (month: string) => `Bulan ${monthName(month)} sudah ditutup.`

export function receiptMessage(r: { number: string; houseNumber: string; total: number }, url: string, community: string) {
  return `Terima kasih. Pembayaran iuran rumah ${r.houseNumber} sebesar ${rupiah(r.total)} sudah kami terima.\nNo. kuitansi: ${r.number}\n${url}\n${community}`
}

// ---------- Cash book and reports (SPEC 6) ----------

export type Direction = 'in' | 'out'
export const DIRECTION_LABEL: Record<Direction, string> = { in: 'Pemasukan', out: 'Pengeluaran' }
export type Category = { id: number; name: string; direction: Direction; /** `Iuran` and `Saldo awal`, which the app fills itself. */ fixed: boolean; archived: boolean }
export type EntryRow = { id: number; date: string; direction: Direction; category: string; amount: number; method: Method; note: string; fromPayment: boolean; voided: boolean; voidReason: string; by: string; photo: number | null }
export type CashSummary = {
  balance: number; monthIn: number; monthOut: number
  opening: { id: number; date: string; amount: number } | null
  lastClosed: string | null
  /** The month to close next, or null while there is nothing in the book. */
  nextClose: string | null
}
export type Report = {
  month: string; community: Community; opening: number
  income: { name: string; amount: number }[]; expense: { name: string; amount: number }[]
  totalIn: number; totalOut: number; closing: number
  houses: { paid: number; charged: number }
  closed: { at: string; by: string } | null
}

export function reportMessage(r: Report) {
  const lines = (title: string, rows: Report['income'], total: number) => [`*${title}*`, ...rows.map(row => `- ${row.name}: ${rupiah(row.amount)}`), `Jumlah: ${rupiah(total)}`]
  return [
    `*Laporan kas ${monthName(r.month)}*`, r.community.name, '', `Saldo awal: ${rupiah(r.opening)}`, '',
    ...lines('Pemasukan', r.income, r.totalIn), '', ...lines('Pengeluaran', r.expense, r.totalOut), '',
    `*Saldo akhir: ${rupiah(r.closing)}*`, ...(r.houses.charged ? ['', `Iuran bulan ini: ${r.houses.paid} dari ${r.houses.charged} rumah sudah lunas.`] : []),
  ].join('\n')
}

// ---------- Billing and the resident link (SPEC 5.5, 9) ----------

export type BillingRow = { id: number; number: string; rt: string; headName: string; phone?: string; total: number; months: string; billedAt: string | null }
export type Billing = { items: BillingRow[]; total: number; template: string; link: string; community: string }
export type LinkSettings = { token: string; showCash: boolean }
/** The part of a report the link shows. */
export type CashMonth = Pick<Report, 'month' | 'opening' | 'income' | 'expense' | 'totalIn' | 'totalOut' | 'closing'>
/** What anyone with the link sees: never a name, a phone number, or who owes. */
export type LinkPage = { community: Community; cash: { current: CashMonth; last: CashMonth | null } | null; events: LinkEvent[]; announcements: Pick<Announcement, 'id' | 'title' | 'body' | 'at'>[] }
export type HouseView = { community: Community; account: string; today: string; dues: HouseDues; payments: PaymentRow[]; proofs: ProofRow[]; letters: LetterRow[]; ronda: { group: string; weekday: number; personName: string; next: string }[] }

export const HOUSE_COOKIE = 'bukuwarga_rumah'
export const LINK_GONE = 'Tautan tidak ditemukan. Minta tautan terbaru kepada pengurus.'
export const TOO_MANY = 'Terlalu banyak percobaan. Coba lagi nanti.'

/** `Iuran bulanan Oktober 2026 sampai Desember 2026, Iuran 17 Agustus`: what is owed, in few words. Items come oldest first. */
export function itemsText(items: readonly Item[]): string {
  const parts: { typeId: number | null; from: Item; to: Item; count: number }[] = []
  for (const item of items) {
    const run = parts.find(part => part.typeId === item.typeId && part.to.month && item.month && addMonths(part.to.month, 1) === item.month)
    if (run) { run.to = item; run.count++ } else parts.push({ typeId: item.typeId, from: item, to: item, count: 1 })
  }
  return parts.map(part => part.count === 1 ? part.from.label : `${part.from.label} ${part.count === 2 ? 'dan' : 'sampai'} ${monthName(part.to.month!)}`).join(', ')
}
/** Puts the values in the message template of the settings; an unknown `{code}` stays as typed. */
export const billingMessage = (template: string, values: Record<'nama' | 'rumah' | 'bulan' | 'total' | 'link' | 'komunitas', string>) =>
  template.replace(/\{(\w+)\}/g, (typed, key: string) => key in values ? values[key as keyof typeof values] : typed)
export const codeMessage = (r: { headName: string; number: string; code: string }, link: string, community: string) =>
  `Halo, ${r.headName}. Iuran, kuitansi, dan kabar warga bisa dilihat di ${link}\nKode rumah ${r.number}: ${r.code}\nMohon kode ini tidak dibagikan ke orang lain.\n${community}`
/** `Ditagih hari ini`, `Ditagih 3 hari lalu`, or null when never. */
export function billedText(billedAt: string | null, today: string): string | null {
  if (!billedAt) return null
  const days = Math.round((Date.parse(today) - Date.parse(billedAt)) / 86_400_000)
  return days <= 0 ? 'Ditagih hari ini' : days === 1 ? 'Ditagih kemarin' : `Ditagih ${days} hari lalu`
}

// ---------- Transfer proof (SPEC 7) ----------

export type ProofStatus = 'menunggu' | 'disetujui' | 'ditolak'
export const PROOF_LABEL: Record<ProofStatus, string> = { menunggu: 'Menunggu', disetujui: 'Disetujui', ditolak: 'Ditolak' }
export type ProofRow = {
  id: number; at: string; houseId: number; houseNumber: string; headName: string; total: number; transferDate: string; note: string
  lines: (LineInput & { label: string })[]; status: ProofStatus; reason: string; photo: number; decidedBy: string | null; receipt: string | null
}
export const MAX_PHOTO = 5 * 1024 * 1024
export const BAD_PHOTO = 'Berkas harus berupa foto JPG, PNG, atau WebP, maksimal 5 MB.'
export const SESSION_ENDED: AppError = { error: 'Sesi sudah berakhir. Masukkan kode rumah lagi.', status: 401 }
export const DUES_CHANGED = 'Tagihan sudah berubah. Periksa lagi rinciannya.'
/** A file already in the bucket, about to be recorded. */
export type StoredFile = { key: string; type: string; size: number }

// ---------- Announcements and events (SPEC 8.1, 8.2) ----------

export type Announcement = { id: number; title: string; body: string; published: boolean; by: string; at: string }
export type Repeat = 'none' | 'weekly' | 'monthly'
export const REPEAT_LABEL: Record<Repeat, string> = { none: 'Sekali', weekly: 'Setiap minggu', monthly: 'Setiap bulan' }
export type EventInput = { title: string; /** The first or only date. */ date: string; time: string; place: string; person: string; repeat: Repeat; until: string | null }
/** `next` is the first date from today on, or null when it is over. */
export type EventRow = EventInput & { id: number; next: string | null }
/** What the link shows of an event: no names. */
export type LinkEvent = Pick<EventRow, 'title' | 'time' | 'place' | 'repeat'> & { next: string }

/** The first `count` dates of an event from `from` on. A monthly one on a day the month does not have falls on its last day. */
export function nextDates({ date, repeat, until }: Pick<EventInput, 'date' | 'repeat' | 'until'>, from: string, count = 1): string[] {
  const dates: string[] = []
  if (repeat === 'none') return date >= from ? [date] : []
  const behind = from > date ? from : date, day = Number(date.slice(8, 10))
  const at = (step: number) => {
    if (repeat === 'weekly') return addDays(date, step * 7)
    const month = addMonths(date.slice(0, 7), step), last = Number(addDays(`${addMonths(month, 1)}-01`, -1).slice(8, 10))
    return `${month}-${String(Math.min(day, last)).padStart(2, '0')}`
  }
  // The step at or just before `from`; earlier ones are skipped without walking through them.
  let step = repeat === 'weekly' ? Math.floor((Date.parse(behind) - Date.parse(date)) / (7 * 86_400_000))
    : (Number(behind.slice(0, 4)) - Number(date.slice(0, 4))) * 12 + Number(behind.slice(5, 7)) - Number(date.slice(5, 7))
  for (; dates.length < count; step++) {
    const next = at(step)
    if (until && next > until) break
    if (next >= from) dates.push(next)
  }
  return dates
}

// ---------- Cover letters (SPEC 8.3) ----------

export type LetterStatus = 'diajukan' | 'disetujui' | 'ditolak'
export const LETTER_LABEL: Record<LetterStatus, string> = { diajukan: 'Diajukan', disetujui: 'Disetujui', ditolak: 'Ditolak' }
export type LetterRow = {
  id: number; at: string; houseId: number; houseNumber: string; residentName: string; purpose: string; details: string
  status: LetterStatus; reason: string; number: string | null; decidedBy: string | null
}
/** An approved letter on paper. */
export type Letter = {
  number: string; date: string; community: Community; /** Its lines; the first one is the biggest. */ letterhead: string; signedName: string; signature: number | null
  houseNumber: string; rt: string; residentName: string; purpose: string; details: string
}
export const LETTER_DECIDED = 'Surat ini sudah diputuskan.'

// ---------- Ronda (SPEC 8.4) ----------

export const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0] as const
export const dayName = (weekday: number) => DAYS[weekday]!
export type Attendance = 'hadir' | 'izin' | 'alpa'
export const ATTENDANCE_LABEL: Record<Attendance, string> = { hadir: 'Hadir', izin: 'Izin', alpa: 'Alpa' }
export type RondaMember = { id: number; houseId: number; houseNumber: string; personName: string; phone: string }
export type RondaGroup = { id: number; name: string; weekday: number; /** Its next night, today included. */ next: string; members: RondaMember[] }
export type RondaNight = { memberId: number; status: Attendance; note: string }
export type RondaRecap = { houseId: number; houseNumber: string; headName: string } & Record<Attendance, number>
export const WRONG_NIGHT = 'Kelompok ini tidak bertugas pada tanggal tersebut.'
export const nextNight = (weekday: number, from: string) => addDays(from, (weekday - weekdayOf(from) + 7) % 7)
export const rondaMessage = (group: RondaGroup, community: string, person?: string) =>
  `${person ? `Halo ${person}, mengingatkan` : 'Mengingatkan'} jadwal ronda *${group.name}* pada ${dayDate(group.next)}.${person ? '' : `\n\n${group.members.map((member, i) => `${i + 1}. ${member.personName} (${member.houseNumber})`).join('\n')}`}\n\nBila berhalangan, mohon kabari pengurus. Terima kasih.\n${community}`

// ---------- Dashboard and first run (SPEC 10) ----------

export const SETUP_STEPS = ['community', 'opening', 'dues', 'houses'] as const
export type SetupStep = typeof SETUP_STEPS[number]
export type SetupState = Record<SetupStep, 'open' | 'done' | 'skipped'>
/** Null marks a part the role may not see. */
export type HomeData = {
  cash: { balance: number; monthIn: number; monthOut: number }
  dues: { paid: number; charged: number; arrears: number; late: number }
  proofs: number | null; letters: number | null; events: EventRow[] | null
  /** The groups on duty tonight. */
  ronda: RondaGroup[] | null
  /** For the admin, until every step is done or skipped. */
  setup: SetupState | null
}
