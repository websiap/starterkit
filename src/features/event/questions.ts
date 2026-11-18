// Pertanyaan pendaftaran (SPEC: "Pertanyaan pendaftaran"): the organizer's questions and the answers stored per order
// and per attendee. Runs inside the Durable Object; the rules are in answers.ts.
import { CHECKED, CONDITION_TYPES, appliesTo, checkAnswers, displayAnswer, type Answers, type Question } from './answers'
import type { AnswerView, QuestionInput } from './contract'

type Row = Omit<Question, 'ticket_type_ids' | 'options' | 'show_when' | 'blocking_values' | 'required' | 'hidden_at_checkout'> & {
  ticket_type_ids: string | null; options: string; show_when: string; blocking_values: string; required: number; hidden_at_checkout: number
}

const questionOf = (row: Row): Question => ({
  id: row.id, applies_to: row.applies_to, ticket_type_ids: row.ticket_type_ids ? JSON.parse(row.ticket_type_ids) as number[] : null, type: row.type, title: row.title,
  description: row.description, options: JSON.parse(row.options) as string[], required: row.required === 1, hidden_at_checkout: row.hidden_at_checkout === 1,
  parent_id: row.parent_id, show_when: JSON.parse(row.show_when) as string[], blocking_values: JSON.parse(row.blocking_values) as string[], blocking_message: row.blocking_message, sort: row.sort,
})

/** The event's questions: order questions first, then attendee questions, each in their order. */
export const listQuestions = (sql: SqlStorage, eventId: number): Question[] =>
  sql.exec<Row>(`SELECT * FROM event_questions WHERE event_id = ? ORDER BY applies_to = 'attendee', sort, id`, eventId).toArray().map(questionOf)

export const eventExists = (sql: SqlStorage, eventId: number) => sql.exec('SELECT 1 FROM events WHERE id = ?', eventId).toArray().length > 0

/** Checks what only the database knows: tickets are the event's, and a follow-up's parent can carry one. */
function problem(sql: SqlStorage, eventId: number, input: QuestionInput, questionId?: number): string | null {
  if (input.ticket_type_ids) {
    const owned = sql.exec(`SELECT id FROM event_ticket_types WHERE event_id = ? AND id IN (${input.ticket_type_ids.map(() => '?').join(', ')})`, eventId, ...input.ticket_type_ids).toArray()
    if (owned.length !== input.ticket_type_ids.length) return 'Ada tiket yang tidak ditemukan.'
  }
  if (input.parent_id !== null) {
    const parent = listQuestions(sql, eventId).find((q) => q.id === input.parent_id)
    if (!parent || parent.id === questionId) return 'Pertanyaan induk tidak ditemukan.'
    if (parent.applies_to !== input.applies_to) return 'Pertanyaan lanjutan harus untuk penjawab yang sama dengan induknya.'
    if (!CONDITION_TYPES.includes(parent.type)) return 'Pertanyaan induk harus berupa pilihan atau kotak centang.'
    const allowed = parent.type === 'checkbox' ? [CHECKED] : parent.options
    if (input.show_when.some((v) => !allowed.includes(v))) return 'Jawaban pemicu harus salah satu pilihan pertanyaan induk.'
    // No loops: walking up from the parent must not reach this question.
    const byId = new Map(listQuestions(sql, eventId).map((q) => [q.id, q]))
    for (let at = parent.parent_id; at !== null; at = byId.get(at)?.parent_id ?? null) if (at === questionId) return 'Pertanyaan lanjutan tidak boleh berputar.'
  }
  return null
}

const columns = (input: QuestionInput) => [input.applies_to, input.ticket_type_ids ? JSON.stringify(input.ticket_type_ids) : null, input.type, input.title, input.description,
  JSON.stringify(input.options), input.required ? 1 : 0, input.hidden_at_checkout ? 1 : 0, input.parent_id, JSON.stringify(input.show_when), JSON.stringify(input.blocking_values), input.blocking_message]

/** Creates a question at the end of its column, or updates one. Null when the event or question is not found. */
export function saveQuestion(sql: SqlStorage, eventId: number, input: QuestionInput, questionId?: number): Question | string | null {
  if (!eventExists(sql, eventId)) return null
  const error = problem(sql, eventId, input, questionId)
  if (error) return error
  let id = questionId
  if (id === undefined) {
    const { sort } = sql.exec<{ sort: number }>('SELECT COALESCE(max(sort) + 1, 0) AS sort FROM event_questions WHERE event_id = ? AND applies_to = ?', eventId, input.applies_to).one()
    id = sql.exec<{ id: number }>(`INSERT INTO event_questions (applies_to, ticket_type_ids, type, title, description, options, required, hidden_at_checkout, parent_id, show_when, blocking_values,
      blocking_message, event_id, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`, ...columns(input), eventId, sort).one().id
  } else {
    const current = listQuestions(sql, eventId).find((q) => q.id === id)
    if (!current) return null
    if (current.applies_to !== input.applies_to && sql.exec('SELECT 1 FROM event_questions WHERE parent_id = ? LIMIT 1', id).toArray().length) return 'Pertanyaan ini punya pertanyaan lanjutan; penjawabnya tidak bisa diganti.'
    sql.exec(`UPDATE event_questions SET applies_to = ?, ticket_type_ids = ?, type = ?, title = ?, description = ?, options = ?, required = ?, hidden_at_checkout = ?, parent_id = ?,
      show_when = ?, blocking_values = ?, blocking_message = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`, ...columns(input), id)
  }
  return listQuestions(sql, eventId).find((q) => q.id === id) ?? null
}

export function duplicateQuestion(sql: SqlStorage, eventId: number, questionId: number): Question | string | null {
  const question = listQuestions(sql, eventId).find((q) => q.id === questionId)
  if (!question) return null
  const { id: _id, sort: _sort, ...input } = question
  return saveQuestion(sql, eventId, { ...input, title: `${question.title.slice(0, 190)} (salinan)` })
}

/** Deletes a question with its follow-ups and their answers. */
export const deleteQuestion = (sql: SqlStorage, eventId: number, questionId: number) =>
  sql.exec('DELETE FROM event_questions WHERE id = ? AND event_id = ? RETURNING id', questionId, eventId).toArray().length > 0

/** Sets the order of one column's questions. */
export function sortQuestions(sql: SqlStorage, eventId: number, ids: number[]): boolean {
  const owned = sql.exec<{ applies_to: string }>(`SELECT applies_to FROM event_questions WHERE event_id = ? AND id IN (${ids.map(() => '?').join(', ')})`, eventId, ...ids).toArray()
  if (owned.length !== ids.length || new Set(owned.map((q) => q.applies_to)).size > 1) return false
  ids.forEach((id, sort) => sql.exec('UPDATE event_questions SET sort = ? WHERE id = ?', sort, id))
  return true
}

/** Copies an event's questions onto its duplicate, mapping ticket and parent ids. */
export function copyQuestions(sql: SqlStorage, from: number, to: number, tickets: Map<number, number>) {
  const ids = new Map<number, number>()
  const questions = listQuestions(sql, from)
  // Parents first, so a follow-up finds its parent's new id.
  const ordered = [...questions].sort((a, b) => depth(a, questions) - depth(b, questions))
  for (const q of ordered) {
    const ticketIds = q.ticket_type_ids?.map((id) => tickets.get(id)).filter((id): id is number => id !== undefined) ?? null
    const { id } = sql.exec<{ id: number }>(`INSERT INTO event_questions (applies_to, ticket_type_ids, type, title, description, options, required, hidden_at_checkout, parent_id, show_when,
      blocking_values, blocking_message, event_id, sort) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      ...columns({ ...q, ticket_type_ids: ticketIds && ticketIds.length ? ticketIds : null, parent_id: q.parent_id === null ? null : ids.get(q.parent_id) ?? null }), to, q.sort).one()
    ids.set(q.id, id)
  }
}
const depth = (q: Question, all: Question[]): number => { let d = 0; for (let at = q.parent_id; at !== null && d < 50; d++) at = all.find((x) => x.id === at)?.parent_id ?? null; return d }

/** The questions that apply to an order's tickets (order questions) or to one attendee's ticket. */
export const orderQuestions = (questions: Question[], ticketIds: number[]) => questions.filter((q) => q.applies_to === 'order' && appliesTo(q, ticketIds))
export const attendeeQuestions = (questions: Question[], ticketId: number) => questions.filter((q) => q.applies_to === 'attendee' && appliesTo(q, [ticketId]))

/** Replaces stored answers for an order (attendeeId null) or one attendee, keeping answers to questions not in `keepOthers`' scope. */
export function storeAnswers(sql: SqlStorage, orderId: number, attendeeId: number | null, values: { question_id: number; value: string }[], replace: number[]) {
  if (replace.length) {
    sql.exec(`DELETE FROM event_answers WHERE order_id = ? AND attendee_id ${attendeeId === null ? 'IS NULL' : '= ?'} AND question_id IN (${replace.map(() => '?').join(', ')})`,
      orderId, ...(attendeeId === null ? [] : [attendeeId]), ...replace)
  }
  for (const v of values) sql.exec('INSERT INTO event_answers (order_id, attendee_id, question_id, value) VALUES (?, ?, ?, ?)', orderId, attendeeId, v.question_id, v.value)
}

/** Stored answers, keyed by attendee id ('order' for the order's own), as the organizer sees them. */
export function answersOf(sql: SqlStorage, orderId: number): Map<number | 'order', AnswerView[]> {
  const map = new Map<number | 'order', AnswerView[]>()
  for (const row of sql.exec<{ attendee_id: number | null; question_id: number; title: string; value: string; hidden_at_checkout: number }>(`SELECT a.attendee_id, a.question_id, q.title, a.value,
      q.hidden_at_checkout FROM event_answers a JOIN event_questions q ON q.id = a.question_id WHERE a.order_id = ? ORDER BY q.applies_to = 'attendee', q.sort, q.id`, orderId)) {
    const key = row.attendee_id ?? 'order'
    map.set(key, [...map.get(key) ?? [], { question_id: row.question_id, title: row.title, value: displayAnswer(row.value), raw: row.value, hidden_at_checkout: row.hidden_at_checkout === 1 }])
  }
  return map
}

/** Raw stored answers (for editing), keyed like answersOf. */
export function rawAnswers(sql: SqlStorage, orderId: number, attendeeId: number | null): Record<string, string> {
  return Object.fromEntries(sql.exec<{ question_id: number; value: string }>(`SELECT question_id, value FROM event_answers WHERE order_id = ? AND attendee_id ${attendeeId === null ? 'IS NULL' : '= ?'}`,
    orderId, ...(attendeeId === null ? [] : [attendeeId])).toArray().map((r) => [String(r.question_id), r.value]))
}

/**
 * Staff change the answers of an order (attendeeId null) or an attendee: any question that applies, hidden ones too,
 * without "wajib". Null when the order or attendee is not the event's.
 */
export function editAnswers(sql: SqlStorage, eventId: number, orderId: number | null, attendeeId: number | null, answers: Answers): true | string | null {
  if (orderId === null) orderId = sql.exec<{ order_id: number }>('SELECT order_id FROM event_attendees WHERE id = ?', attendeeId).toArray()[0]?.order_id ?? 0
  const order = sql.exec<{ id: number }>('SELECT id FROM event_orders WHERE id = ? AND event_id = ?', orderId, eventId).toArray()[0]
  if (!order) return null
  const questions = listQuestions(sql, eventId)
  let scope: Question[]
  if (attendeeId === null) {
    const tickets = sql.exec<{ ticket_type_id: number }>('SELECT DISTINCT ticket_type_id FROM event_order_items WHERE order_id = ?', orderId).toArray().map((r) => r.ticket_type_id)
    scope = orderQuestions(questions, tickets)
  } else {
    const attendee = sql.exec<{ ticket_type_id: number }>('SELECT ticket_type_id FROM event_attendees WHERE id = ? AND order_id = ?', attendeeId, orderId).toArray()[0]
    if (!attendee) return null
    scope = attendeeQuestions(questions, attendee.ticket_type_id)
  }
  const values = checkAnswers(scope, answers, { staff: true })
  if (typeof values === 'string') return values
  storeAnswers(sql, orderId, attendeeId, values, scope.map((q) => q.id))
  return true
}

/** For CSV exports: the event's questions of one kind, and each row's answers by question id. */
export function answerColumns(sql: SqlStorage, eventId: number, appliesTo: 'order' | 'attendee') {
  const questions = listQuestions(sql, eventId).filter((q) => q.applies_to === appliesTo)
  const byRow = new Map<number, Map<number, string>>()
  for (const row of sql.exec<{ key: number; question_id: number; value: string }>(`SELECT ${appliesTo === 'order' ? 'a.order_id' : 'a.attendee_id'} AS key, a.question_id, a.value
      FROM event_answers a JOIN event_questions q ON q.id = a.question_id WHERE q.event_id = ? AND q.applies_to = ?`, eventId, appliesTo)) {
    if (!byRow.has(row.key)) byRow.set(row.key, new Map())
    byRow.get(row.key)!.set(row.question_id, displayAnswer(row.value))
  }
  return { headers: questions.map((q) => q.title), cells: (id: number) => questions.map((q) => byRow.get(id)?.get(q.id) ?? '') }
}
