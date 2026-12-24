// What a question may hold (SPEC 3 and 6): one check for the editor, the import preview, and the server. Pure.
import { LIMITS, TYPES, invalid, text, type AppError, type Contents, type Keyed, type QuestionCore, type QuestionType } from './contract'

const list = (value: unknown): unknown[] => Array.isArray(value) ? value : []
const record = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {}
const filled = (value: unknown): string[] => list(value).map(text).filter(Boolean)

class Problem extends Error {}
const refuse = (message: string): never => { throw new Problem(message) }
const short = (value: string, max: number = LIMITS.option) => { if (value.length > max) refuse(`Teks terlalu panjang (maksimal ${max.toLocaleString('id-ID')} karakter).`); return value }
const atMost = <T>(items: T[], max: number, what: string) => { if (items.length > max) refuse(`Paling banyak ${max} ${what}.`); return items }

/** The marks `[[1]]`, `[[2]]`, … in the order they are read. */
export const blankMarks = (body: string) => [...body.matchAll(/\[\[(\d{1,2})\]\]/g)].map(match => Number(match[1]))

const CONTENT: { [T in QuestionType]: (raw: Record<string, unknown>, body: string) => Contents[T] } = {
  single: raw => options(raw, 6, right => { if (right !== 1) refuse('Pilih satu jawaban benar.') }),
  multiple: raw => options(raw, 8, right => { if (!right) refuse('Pilih paling sedikit satu jawaban benar.') }),
  truefalse: raw => {
    const rows = list(raw.rows).map(record).map(row => ({ t: short(text(row.t)), ok: row.ok === true })).filter(row => row.t)
    if (!rows.length) refuse('Isi paling sedikit satu pernyataan.')
    return { rows: atMost(rows, 8, 'pernyataan') }
  },
  match: raw => {
    const pairs = list(raw.pairs).map(record).map(pair => ({ l: short(text(pair.l)), r: short(text(pair.r)) })).filter(pair => pair.l || pair.r)
    if (pairs.some(pair => !pair.l || !pair.r)) refuse('Setiap pasangan harus diisi kiri dan kanan.')
    if (pairs.length < 2) refuse('Isi paling sedikit dua pasangan.')
    return { pairs: atMost(pairs, 8, 'pasangan'), extra: atMost(filled(raw.extra).map(item => short(item)), 4, 'pengecoh') }
  },
  order: raw => {
    const items = filled(raw.items).map(item => short(item))
    if (items.length < 2) refuse('Isi paling sedikit dua item.')
    return { items: atMost(items, 8, 'item') }
  },
  category: raw => {
    const groups = list(raw.groups).map(text)
    if (groups.length < 2 || groups.some(group => !group)) refuse('Isi nama setiap kelompok, paling sedikit dua.')
    const items = list(raw.items).map(record).map(item => ({ t: short(text(item.t)), g: Number(item.g) })).filter(item => item.t)
    if (items.length < 2) refuse('Isi paling sedikit dua item.')
    if (items.some(item => !Number.isInteger(item.g) || item.g < 0 || item.g >= groups.length)) refuse('Setiap item harus masuk satu kelompok.')
    return { groups: atMost(groups.map(group => short(group, LIMITS.answer)), 5, 'kelompok'), items: atMost(items, 12, 'item') }
  },
  short: raw => ({ answers: accepted(raw.answers, 'Isi paling sedikit satu jawaban yang diterima.') }),
  blank: (raw, body) => {
    const marks = blankMarks(body)
    if (!marks.length) refuse('Isi paling sedikit satu bagian kosong.')
    const count = atMost(marks, 10, 'bagian kosong').length
    if (marks.some((mark, i) => marks.indexOf(mark) !== i || mark < 1 || mark > count)) refuse('Nomor bagian kosong harus urut dan tidak berulang.')
    const blanks = list(raw.blanks)
    return { blanks: Array.from({ length: count }, (_, i) => accepted(blanks[i], 'Isi jawaban untuk setiap bagian kosong.')) }
  },
  essay: raw => ({ rubric: short(text(raw.rubric), LIMITS.rubric) }),
}

function options(raw: Record<string, unknown>, max: number, check: (right: number) => void): Contents['single'] {
  const found = list(raw.options).map(record).map(option => ({ t: short(text(option.t)), ...(option.ok === true ? { ok: true } : {}) })).filter(option => option.t || option.ok)
  if (found.filter(option => option.t).length < 2) refuse('Isi paling sedikit dua pilihan.')
  if (found.some(option => !option.t)) refuse('Jawaban benar belum diisi teksnya.')
  check(found.filter(option => option.ok).length)
  return { options: atMost(found, max, 'pilihan') }
}
function accepted(value: unknown, message: string): string[] {
  const answers = [...new Set(filled(value))].map(answer => short(answer, LIMITS.answer))
  if (!answers.length) refuse(message)
  return atMost(answers, 10, 'jawaban yang diterima')
}

export const isType = (value: unknown): value is QuestionType => TYPES.includes(value as QuestionType)

/** The content of one type, cleaned, or what is wrong with it. */
export function checkContent(type: QuestionType, content: unknown, body: string): Keyed | AppError {
  try { return { type, content: CONTENT[type](record(content), body) } as Keyed }
  catch (error) { if (error instanceof Problem) return invalid(error.message); throw error }
}

/**
 * The key of a published question, corrected (SPEC 7). Texts and their places stay, because stored answers point at them.
 * `key`: places for `single`, `multiple`, and `order` (first to last); one value per row, pair, or item for the others.
 * More than one option of a `single` may be right: that is what a question with two good answers needs.
 */
export function correctKey(question: Keyed, input: unknown): Keyed | AppError {
  const raw = record(input), key = list(raw.key), { type, content } = question
  const places = (count: number) => [...new Set(key)].filter((at): at is number => typeof at === 'number' && Number.isInteger(at) && at >= 0 && at < count)
  try {
    switch (type) {
      case 'single': case 'multiple': {
        const right = places(content.options.length)
        if (!right.length) refuse('Pilih paling sedikit satu jawaban benar.')
        return { type, content: { options: content.options.map(({ t }, i) => ({ t, ...(right.includes(i) ? { ok: true } : {}) })) } }
      }
      case 'truefalse': return { type, content: { rows: content.rows.map(({ t, ok }, i) => ({ t, ok: typeof key[i] === 'boolean' ? key[i] : ok })) } }
      case 'match': {
        // Every right-hand text stays a choice: somebody may have picked it.
        const rights = [...new Set([...content.pairs.map(pair => pair.r), ...content.extra])]
        const pairs = content.pairs.map(({ l, r }, i) => ({ l, r: rights.includes(key[i] as string) ? key[i] as string : r })), used = new Set(pairs.map(pair => pair.r))
        return { type, content: { pairs, extra: rights.filter(right => !used.has(right)) } }
      }
      case 'order': {
        const right = places(content.items.length)
        if (right.length !== content.items.length) refuse('Urutkan semua item.')
        return { type, content: { items: content.items, right } }
      }
      case 'category': return { type, content: { groups: content.groups, items: content.items.map(({ t, g }, i) => ({ t, g: typeof key[i] === 'number' && content.groups[key[i]] !== undefined ? key[i] : g })) } }
      case 'short': return { type, content: { answers: accepted(key, 'Isi paling sedikit satu jawaban yang diterima.') } }
      case 'blank': return { type, content: { blanks: content.blanks.map((_, i) => accepted(key[i], 'Isi jawaban untuk setiap bagian kosong.')) } }
      case 'essay': return { type, content: { rubric: short(text(raw.key), LIMITS.rubric) } }
    }
  } catch (error) { if (error instanceof Problem) return invalid(error.message); throw error }
}

/** A whole question as it may be stored, without its audio and passage (they are records of their own). */
export function checkQuestion(input: unknown): QuestionCore | AppError {
  const raw = record(input), body = text(raw.body)
  if (!isType(raw.type)) return invalid('Pilih tipe soal.')
  if (!body) return invalid('Pertanyaan wajib diisi.')
  if (body.length > LIMITS.body) return invalid('Pertanyaan terlalu panjang (maksimal 10.000 karakter).')
  const explanation = text(raw.explanation)
  if (explanation.length > LIMITS.explanation) return invalid('Pembahasan terlalu panjang (maksimal 5.000 karakter).')
  const points = raw.points ?? 1
  if (typeof points !== 'number' || !Number.isInteger(points) || points < 1 || points > 100) return invalid('Poin harus antara 1 dan 100.')
  const checked = checkContent(raw.type, raw.content, body)
  if ('error' in checked) return checked
  const audio_id = typeof raw.audio_id === 'string' && raw.audio_id ? raw.audio_id : null
  const plays = raw.audio_plays ?? 0
  if (typeof plays !== 'number' || !Number.isInteger(plays) || plays < 0 || plays > 5) return invalid('Batas putar harus 0 sampai 5.')
  return { ...checked, body, explanation, points, audio_id, audio_plays: audio_id ? plays : 0 }
}

/** Trimmed, lowercase, without `#`, and unique. */
export const cleanTag = (value: unknown) => text(value).replace(/^#+\s*/, '').replace(/\s+/g, ' ').toLowerCase()
export function checkTags(value: unknown): string[] | AppError {
  const tags = [...new Set(list(value).map(cleanTag).filter(Boolean))]
  if (tags.length > 5) return invalid('Paling banyak 5 tag untuk satu soal.')
  if (tags.some(tag => tag.length > 30)) return invalid('Tag paling panjang 30 karakter.')
  return tags
}

/** The files a text mentions: `![](file:<id>)`. */
export const fileIds = (...texts: string[]) => [...new Set(texts.flatMap(part => [...part.matchAll(/!\[[^\]]*\]\(file:([A-Za-z0-9_-]{8,40})\)/g)].map(match => match[1]!)))]
/** Every text of a question that may hold an image. */
export function textsOf(question: Keyed & { body: string; explanation?: string }): string[] {
  const c = question.content
  return [question.body, question.explanation ?? '', ...('options' in c ? c.options.map(o => o.t) : 'rows' in c ? c.rows.map(r => r.t) : 'pairs' in c ? c.pairs.flatMap(p => [p.l, p.r]).concat(c.extra)
    : 'groups' in c ? c.items.map(i => i.t) : 'items' in c ? c.items : [])]
}

/** Numbers the blanks again in reading order, each with its own answers: after a mark was typed, moved, or deleted. */
export function renumberBlanks(body: string, blanks: string[][]): { body: string; blanks: string[][] } {
  const kept: string[][] = []
  return { body: body.replace(/\[\[(\d{1,2})\]\]/g, (_, n: string) => { kept.push(blanks[Number(n) - 1] ?? []); return `[[${kept.length}]]` }), blanks: kept }
}
