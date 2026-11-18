// Registration questions and their answers (SPEC: "Pertanyaan pendaftaran"): which questions show, and whether a set
// of answers is complete and allowed. Pure: the checkout page shows follow-ups with it, the Durable Object checks with it.

export const QUESTION_TYPES = {
  text: 'Teks singkat', textarea: 'Paragraf', radio: 'Pilihan tunggal', select: 'Dropdown', multi_select: 'Pilihan ganda',
  checkbox: 'Kotak centang', date: 'Tanggal', phone: 'Nomor telepon', address: 'Alamat',
} as const
export type QuestionType = keyof typeof QUESTION_TYPES
/** Types answered from a list of options. */
export const CHOICE_TYPES: QuestionType[] = ['radio', 'select', 'multi_select']
/** Types an answer can be compared with: follow-ups and eligibility hang on these. */
export const CONDITION_TYPES: QuestionType[] = [...CHOICE_TYPES, 'checkbox']
/** A ticked checkbox stores this. */
export const CHECKED = 'Ya'

export type Question = {
  id: number
  applies_to: 'order' | 'attendee'
  /** Null: every ticket. An order question shows when the order holds one of them. */
  ticket_type_ids: number[] | null
  type: QuestionType
  title: string
  description: string
  options: string[]
  required: boolean
  /** Not asked at checkout; staff fill it in. */
  hidden_at_checkout: boolean
  /** A follow-up: shows only when the answer to `parent_id` is one of `show_when`. */
  parent_id: number | null
  show_when: string[]
  /** Answers that stop the registration, with the message shown. */
  blocking_values: string[]
  blocking_message: string
  sort: number
}

export type AnswerValue = string | string[]
export type Answers = Record<string, AnswerValue>

export const DEFAULT_BLOCKING_MESSAGE = 'Maaf, Anda belum memenuhi syarat untuk mendaftar acara ini.'

const valuesOf = (value: AnswerValue | undefined): string[] => value === undefined ? [] : Array.isArray(value) ? value : value === '' ? [] : [value]
const isEmpty = (value: AnswerValue | undefined) => valuesOf(value).every((v) => v.trim() === '')

/** Whether a question is asked for these tickets (an order's, or one attendee's). */
export const appliesTo = (question: Pick<Question, 'ticket_type_ids'>, ticketIds: number[]) =>
  question.ticket_type_ids === null || ticketIds.some((id) => question.ticket_type_ids!.includes(id))

/** Whether a question shows given the answers so far: its parent shows and was answered with a value it waits for. */
export function isVisible(question: Question, byId: Map<number, Question>, answers: Answers, seen = new Set<number>()): boolean {
  if (question.parent_id === null) return true
  const parent = byId.get(question.parent_id)
  if (!parent || seen.has(parent.id)) return false
  if (!isVisible(parent, byId, answers, new Set([...seen, question.id]))) return false
  return valuesOf(answers[String(parent.id)]).some((v) => question.show_when.includes(v))
}

/** "a, b" for a multi-value answer stored as JSON; the text otherwise. */
export function displayAnswer(stored: string): string {
  if (stored.startsWith('[')) { try { const list: unknown = JSON.parse(stored); if (Array.isArray(list)) return list.join(', ') } catch { /* text */ } }
  return stored
}

/** A stored answer back to the form's value. */
export const parseStored = (question: Pick<Question, 'type'>, stored: string): AnswerValue => {
  if (question.type !== 'multi_select') return stored
  try { const list: unknown = JSON.parse(stored); return Array.isArray(list) ? list.map(String) : [] } catch { return [] }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const PHONE = /^[0-9+()\-\s]{6,20}$/

/**
 * Checks answers to `questions` (those that apply here, in display order). Buyers skip questions hidden at checkout;
 * staff (`staff: true`) answer any and are not held to "wajib". Returns the values to store (multi answers as JSON),
 * or the first problem, prefixed with `label` ("Peserta 2: ").
 */
export function checkAnswers(questions: Question[], answers: Answers, { staff = false, label = '' } = {}): { question_id: number; value: string }[] | string {
  const byId = new Map(questions.map((q) => [q.id, q]))
  const out: { question_id: number; value: string }[] = []
  for (const question of questions) {
    if (question.hidden_at_checkout && !staff) continue
    if (!isVisible(question, byId, answers)) continue
    const raw = answers[String(question.id)]
    const title = `${label}“${question.title}”`
    if (isEmpty(raw)) {
      if (question.required && !staff) return `${title} wajib diisi.`
      continue
    }
    const values = valuesOf(raw).map((v) => v.trim()).filter(Boolean)
    if (question.type !== 'multi_select' && (Array.isArray(raw) || values.length !== 1)) return `${title}: jawaban tidak valid.`
    const value = values[0]!
    switch (question.type) {
      case 'text': if (value.length > 500) return `${title}: maks. 500 karakter.`; break
      case 'textarea': case 'address': if (value.length > 2000) return `${title}: maks. 2.000 karakter.`; break
      case 'phone': if (!PHONE.test(value)) return `${title}: nomor tidak valid.`; break
      case 'date': if (!DAY.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) return `${title}: tanggal tidak valid.`; break
      case 'checkbox': if (value !== CHECKED) return `${title}: jawaban tidak valid.`; break
      default: if (values.some((v) => !question.options.includes(v))) return `${title}: pilih dari pilihan yang ada.`
    }
    if (!staff && values.some((v) => question.blocking_values.includes(v))) return question.blocking_message || DEFAULT_BLOCKING_MESSAGE
    out.push({ question_id: question.id, value: question.type === 'multi_select' ? JSON.stringify(values) : value })
  }
  return out
}
