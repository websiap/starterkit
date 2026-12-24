// One participant's paper (SPEC 8 and 11): the order they see, what they are sent, and their answers turned back into the
// question's own places. The order comes from the attempt's seed, which never leaves the server: an ordering question
// stores its items in the right order, so sending a place (or the seed) would send the key. Pure.
import { LIMITS, type Answer, type ExamQuestion, type Keyed, type ReviewItem, type ShownQuestion } from './contract'

/** Repeatable random numbers (0 to 1) for one attempt and one purpose. FNV-1a, then mulberry32. */
function random(seed: string, key: string) {
  let state = 0x811c9dc5
  for (const char of `${seed}/${key}`) state = Math.imul(state ^ char.charCodeAt(0), 0x01000193)
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
function shuffled<T>(items: readonly T[], seed: string, key: string): T[] {
  const next = random(seed, key), out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(next() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/** The order of the questions. Those that share a passage or a clip stay together, in their own order. */
export function orderQuestions<Q extends Pick<ExamQuestion, 'id' | 'passage_id' | 'audio_id'>>(questions: readonly Q[], seed: string, mix: boolean): Q[] {
  if (!mix) return [...questions]
  const blocks: { items: Q[]; keys: Set<string> }[] = []
  for (const question of questions) {
    const keys = [question.passage_id === null ? '' : `p${question.passage_id}`, question.audio_id === null ? '' : `a${question.audio_id}`].filter(Boolean)
    const joined = blocks.filter(block => keys.some(key => block.keys.has(key)))
    const block = joined[0] ?? { items: [], keys: new Set<string>() }
    if (!joined.length) blocks.push(block)
    for (const other of joined.slice(1)) { // a question with both ties two blocks into one
      block.items.push(...other.items); other.keys.forEach(key => block.keys.add(key))
      blocks.splice(blocks.indexOf(other), 1)
    }
    block.items.push(question); keys.forEach(key => block.keys.add(key))
  }
  const place = new Map(questions.map((question, i) => [question.id, i]))
  return shuffled(blocks, seed, 'questions').flatMap(block => block.items.sort((a, b) => place.get(a.id)! - place.get(b.id)!))
}

/** Shown place → the question's own place. Ordering items are always shuffled: their own order is the key. */
function places(question: Keyed & { id: number }, seed: string, mix: boolean): number[] {
  const c = question.content
  const count = 'options' in c ? c.options.length : 'items' in c ? c.items.length : 0
  const own = Array.from({ length: count }, (_, i) => i)
  return mix || question.type === 'order' ? shuffled(own, seed, `q${question.id}`) : own
}
/** The right-hand side of a matching question: each text once, sorted first so neither the pairs nor a corrected key shows through. */
const rightsOf = (question: Extract<Keyed, { type: 'match' }> & { id: number }, seed: string) =>
  shuffled([...new Set([...question.content.pairs.map(pair => pair.r), ...question.content.extra])].sort(), seed, `r${question.id}`)

/** What the participant is sent of a question. Built field by field, so nothing is sent that is not named here. */
export function showQuestion(question: ExamQuestion, seed: string, mix: boolean): ShownQuestion {
  const base = { id: question.id, body: question.body, points: question.points, passage: question.passage_id, audio: question.audio_id ? { id: question.audio_id, plays: question.audio_plays } : null }
  const order = places(question, seed, mix)
  switch (question.type) {
    case 'single': case 'multiple': return { ...base, type: question.type, options: order.map(i => question.content.options[i]!.t) }
    case 'truefalse': return { ...base, type: question.type, rows: question.content.rows.map(row => row.t) }
    case 'match': return { ...base, type: question.type, lefts: question.content.pairs.map(pair => pair.l), rights: rightsOf(question, seed) }
    case 'order': return { ...base, type: question.type, items: order.map(i => question.content.items[i]!) }
    case 'category': return { ...base, type: question.type, groups: question.content.groups, items: order.map(i => question.content.items[i]!.t) }
    case 'short': case 'blank': case 'essay': return { ...base, type: question.type }
  }
}

/** What one save may be: a little under the 512 KB that the API takes. */
const SAVE_BYTES = 500_000
/**
 * How long each essay may be, so that a save with everything filled in still fits: 3 bytes a character, which covers
 * Arabic and Chinese. Null when even short essays would not fit; such an exam cannot be published.
 */
export function essayLimit(questions: readonly Keyed[]): number | null {
  let rest = SAVE_BYTES - 20_000, essays = 0
  for (const { type, content } of questions) {
    if (type === 'essay') essays++
    rest -= 60 + (type === 'short' ? LIMITS.answer * 3 : type === 'blank' ? content.blanks.length * (LIMITS.answer * 3 + 10)
      : type === 'match' ? content.pairs.length * (Math.max(...[...content.pairs.map(pair => pair.r), ...content.extra].map(text => text.length)) * 3 + 10) : type === 'category' ? content.items.length * 10 : 60)
  }
  const each = essays ? Math.min(LIMITS.essay, Math.floor(rest / essays / 3)) : LIMITS.essay
  return rest < 0 || each < 500 ? null : each
}

const place = (value: unknown, count: number) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < count ? value : null
const entries = (value: unknown): [string, unknown][] => value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value) : []

/** A participant's answer in the question's own places, or undefined when it is empty or not an answer to this question. */
export function readAnswer(question: ExamQuestion, seed: string, mix: boolean, shown: unknown): Answer | undefined {
  const order = places(question, seed, mix)
  const rows = <T extends string | number | boolean>(list: [string, T][]) => list.length ? Object.fromEntries(list) as Record<string, T> : undefined
  const typed = (value: unknown, max: number) => typeof value === 'string' && value.trim() ? value.slice(0, max) : undefined
  switch (question.type) {
    case 'single': { const at = place(shown, order.length); return at === null ? undefined : order[at] }
    case 'multiple': {
      const picks = Array.isArray(shown) ? [...new Set(shown.flatMap(value => place(value, order.length) ?? []))].map(at => order[at]!).sort((a, b) => a - b) : []
      return picks.length ? picks : undefined
    }
    case 'order': {
      const list = Array.isArray(shown) ? shown.map(value => place(value, order.length)) : []
      return list.length === order.length && !list.includes(null) && new Set(list).size === list.length ? list.map(at => order[at!]!) : undefined
    }
    case 'truefalse': return rows(entries(shown).flatMap(([key, value]) => place(Number(key), question.content.rows.length) !== null && typeof value === 'boolean' ? [[key, value]] as [string, boolean][] : []))
    case 'match': {
      const rights = new Set(rightsOf(question, seed))
      return rows(entries(shown).flatMap(([key, value]) => place(Number(key), question.content.pairs.length) !== null && typeof value === 'string' && rights.has(value) ? [[key, value]] as [string, string][] : []))
    }
    case 'category': return rows(entries(shown).flatMap(([key, value]) => {
      const item = place(Number(key), order.length), group = place(value, question.content.groups.length)
      return item === null || group === null ? [] : [[String(order[item]), group]] as [string, number][]
    }))
    case 'blank': return rows(entries(shown).flatMap(([key, value]) => {
      const answer = typed(value, LIMITS.answer)
      return place(Number(key) - 1, question.content.blanks.length) === null || answer === undefined ? [] : [[key, answer]] as [string, string][]
    }))
    case 'short': return typed(shown, LIMITS.answer)
    case 'essay': return typed(shown, LIMITS.essay)
  }
}

/** A stored answer in the places this participant sees. */
export function showAnswer(question: ExamQuestion, seed: string, mix: boolean, answer: Answer): unknown {
  const order = places(question, seed, mix)
  switch (question.type) {
    case 'single': return order.indexOf(answer as number)
    case 'multiple': return (answer as number[]).map(own => order.indexOf(own)).sort((a, b) => a - b)
    case 'order': return (answer as number[]).map(own => order.indexOf(own))
    case 'category': return Object.fromEntries(Object.entries(answer as Record<string, number>).map(([own, group]) => [order.indexOf(Number(own)), group]))
    default: return answer
  }
}

/** A question with its key and an answer. Options stand where the participant saw them, so "B" means the same to everybody. */
export function reviewQuestion(question: ExamQuestion, seed: string, mix: boolean, answer: Answer | undefined, got: number | null): ReviewItem {
  const { position: _, ...rest } = question
  if (question.type !== 'single' && question.type !== 'multiple') return { ...rest, answer: answer ?? null, got } as ReviewItem
  const options = places(question, seed, mix).map(i => question.content.options[i]!)
  return { ...rest, content: { options }, answer: answer === undefined ? null : showAnswer(question, seed, mix, answer) as Answer, got } as ReviewItem
}
