// Pendaftaran Reseller (pure): the signup page's settings, a buyer's application, and staff decisions. A signed-in
// customer applies on `/daftar-reseller`; staff approve it into a reseller group or reject it with a reason.
import type { FieldErrors } from './contract'

export type SignupQuestionKind = 'text' | 'textarea' | 'select'
/** A question staff add to the form. `id` stays across edits, so answers keep their question. */
export type SignupQuestion = { id: string; label: string; kind: SignupQuestionKind; options: string[]; required: boolean }
export type SignupForm = {
  enabled: boolean; title: string; intro: string; questions: SignupQuestion[]
  /** The group the approve dialog proposes. */
  defaultGroupId: number | null
}

export type ApplicationStatus = 'pending' | 'approved' | 'rejected'
export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak' }

export type ApplicationInput = { phone: string; district: string; answers: Record<string, string> }
export type Application = {
  id: number; status: ApplicationStatus
  customer: { code: string; name: string; email: string } | null
  phone: string; district: string; regionLabel: string
  /** Answers with the question as it was asked. */
  answers: { label: string; value: string }[]
  groupId: number | null; groupName: string | null; reason: string
  createdAt: number; decidedAt: number | null; decidedBy: string | null
}
export type ApplicationDecision = { action: 'approve'; groupId: number } | { action: 'reject'; reason: string }

/** What `/daftar-reseller` shows a visitor. */
export type SignupPage = {
  form: Pick<SignupForm, 'title' | 'intro' | 'questions'>
  /** Null when nobody is signed in. */
  account: { name: string; email: string; phone: string } | null
  /** The reseller group the customer is already in. */
  group: string | null
  /** The customer's latest application. */
  application: { status: ApplicationStatus; reason: string; createdAt: number } | null
}

export const SIGNUP_LIMITS = { title: 120, intro: 3000, questions: 15, label: 200, options: 20, option: 100, answer: 2000, reason: 500, phone: 30 } as const

export const DEFAULT_SIGNUP_FORM: SignupForm = {
  enabled: false, title: 'Daftar Jadi Reseller',
  intro: 'Dapatkan harga khusus reseller untuk dijual kembali. Isi formulir ini; hasilnya tampil di halaman ini setelah pendaftaranmu diperiksa.',
  questions: [
    { id: 'usaha', label: 'Nama toko atau usaha', kind: 'text', options: [], required: false },
    { id: 'rencana', label: 'Ceritakan rencana jualanmu (online, toko fisik, dll.)', kind: 'textarea', options: [], required: true },
  ],
  defaultGroupId: null,
}

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const KINDS: SignupQuestionKind[] = ['text', 'textarea', 'select']

export function parseSignupForm(value: unknown): { value: SignupForm } | FieldErrors | null {
  if (!isRecord(value) || !Array.isArray(value.questions) || typeof value.enabled !== 'boolean') return null
  const L = SIGNUP_LIMITS
  const errors: Record<string, string> = {}
  const title = text(value.title)
  if (!title || title.length > L.title) errors.title = 'Isi judul halaman.'
  const intro = text(value.intro)
  if (intro.length > L.intro) errors.intro = `Maks. ${L.intro} karakter.`
  const groupId = value.defaultGroupId === null || value.defaultGroupId === undefined ? null : value.defaultGroupId
  if (groupId !== null && !Number.isInteger(groupId)) return null
  if (value.questions.length > L.questions) errors.questions = `Maks. ${L.questions} pertanyaan.`
  const questions: SignupQuestion[] = []
  const ids = new Set<string>()
  for (const q of value.questions.slice(0, L.questions)) {
    if (!isRecord(q) || !KINDS.includes(q.kind as SignupQuestionKind) || typeof q.required !== 'boolean') return null
    const kind = q.kind as SignupQuestionKind
    // A new question has no id yet: it gets one from its position, unique within the form.
    let id = typeof q.id === 'string' && /^[a-z0-9-]{1,40}$/.test(q.id) ? q.id : ''
    if (!id || ids.has(id)) { let n = questions.length + 1; while (ids.has(`q${n}`)) n++; id = `q${n}` }
    ids.add(id)
    const label = text(q.label)
    const options = kind === 'select' && Array.isArray(q.options) ? [...new Set(q.options.map(text).filter(Boolean))] : []
    if (!label || label.length > L.label) errors.questions = 'Setiap pertanyaan perlu teks (maks. 200 karakter).'
    else if (kind === 'select' && (options.length < 2 || options.length > L.options || options.some((o) => o.length > L.option))) errors.questions = `"${label}": isi 2–${L.options} pilihan.`
    questions.push({ id, label, kind, options, required: q.required })
  }
  if (Object.keys(errors).length) return { errors }
  return { value: { enabled: value.enabled, title, intro, questions, defaultGroupId: groupId as number | null } }
}

const validPhone = (phone: string) => phone.replace(/\D/g, '').length >= 9 && phone.length <= SIGNUP_LIMITS.phone && /^[+\d\s().-]+$/.test(phone)

/** A buyer's application against the form's current questions. */
export function parseApplication(value: unknown, questions: SignupQuestion[]): { value: ApplicationInput } | FieldErrors | null {
  if (!isRecord(value) || (value.answers !== undefined && !isRecord(value.answers))) return null
  const errors: Record<string, string> = {}
  const phone = text(value.phone)
  if (!validPhone(phone)) errors.phone = 'Isi nomor telepon/WhatsApp yang benar.'
  const district = text(value.district)
  if (!/^\d{2}\.\d{2}\.\d{2}$/.test(district)) errors.district = 'Pilih kecamatan dari daftar.'
  const given = (value.answers ?? {}) as Record<string, unknown>
  const answers: Record<string, string> = {}
  for (const q of questions) {
    const answer = text(given[q.id])
    if (q.required && !answer) errors[`q:${q.id}`] = 'Wajib diisi.'
    else if (answer.length > SIGNUP_LIMITS.answer) errors[`q:${q.id}`] = `Maks. ${SIGNUP_LIMITS.answer} karakter.`
    else if (q.kind === 'select' && answer && !q.options.includes(answer)) errors[`q:${q.id}`] = 'Pilih dari daftar.'
    if (answer) answers[q.id] = answer
  }
  if (Object.keys(errors).length) return { errors }
  return { value: { phone, district, answers } }
}

export function parseDecision(value: unknown): { value: ApplicationDecision } | FieldErrors | null {
  if (!isRecord(value)) return null
  if (value.action === 'approve') return Number.isInteger(value.groupId) ? { value: { action: 'approve', groupId: value.groupId as number } } : { errors: { groupId: 'Pilih grup reseller.' } }
  if (value.action !== 'reject') return null
  const reason = text(value.reason)
  if (reason.length > SIGNUP_LIMITS.reason) return { errors: { reason: `Maks. ${SIGNUP_LIMITS.reason} karakter.` } }
  return { value: { action: 'reject', reason } }
}
