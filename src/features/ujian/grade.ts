// Automatic grading (SPEC 10). Pure.
import type { Answer, Keyed } from './contract'

const norm = (value: string) => value.trim().replace(/\s+/g, ' ').toLowerCase()
const numeric = (value: string) => /^[-+]?\d+([.,]\d+)?$/.test(value) ? Number(value.replace(',', '.')) : null
/** Equal without case and extra spaces; two numbers compare as numbers, with `,` or `.` as the decimal mark. */
export function same(a: string, b: string): boolean {
  const left = norm(a), right = norm(b)
  if (left === right) return true
  const x = numeric(left), y = numeric(right)
  return x !== null && y !== null && x === y
}
export const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100

/** The share (0 to 1) an answer earns; null for an essay with text, which waits for a teacher. */
export function shareOf(question: Keyed, answer: Answer | undefined, partial: boolean): number | null {
  if (answer === undefined) return 0
  const rows = (right: boolean[]) => { const n = right.filter(Boolean).length; return partial ? n / right.length : Number(n === right.length) }
  const at = (key: number | string) => typeof answer === 'object' && !Array.isArray(answer) ? answer[key] : undefined
  switch (question.type) {
    case 'essay': return null
    case 'single': return Number(question.content.options[answer as number]?.ok === true)
    case 'multiple': {
      const { options } = question.content, picks = Array.isArray(answer) ? answer : []
      const right = options.filter(option => option.ok).length, hits = picks.filter(i => options[i]?.ok).length, misses = picks.length - hits
      return partial ? Math.max(0, (hits - misses) / right) : Number(hits === right && misses === 0)
    }
    case 'truefalse': return rows(question.content.rows.map((row, i) => at(i) === row.ok))
    case 'match': return rows(question.content.pairs.map((pair, i) => at(i) === pair.r))
    case 'order': {
      const { items, right } = question.content, picks = Array.isArray(answer) ? answer : []
      // Two items with the same text are interchangeable.
      return rows(items.map((_, i) => items[picks[i] ?? -1] === items[right?.[i] ?? i]))
    }
    case 'category': return rows(question.content.items.map((item, i) => at(i) === item.g))
    case 'blank': return rows(question.content.blanks.map((answers, i) => { const typed = at(i + 1); return typeof typed === 'string' && answers.some(other => same(other, typed)) }))
    case 'short': return Number(typeof answer === 'string' && question.content.answers.some(other => same(other, answer)))
  }
}
export function pointsOf(question: Keyed & { points: number }, answer: Answer | undefined, partial: boolean): number | null {
  const share = shareOf(question, answer, partial)
  return share === null ? null : round2(share * question.points)
}

/** 0 to 100, or null while an essay waits. `scores` holds the points per question id. */
export function totalScore(questions: { id: number; points: number }[], scores: Record<string, number | null>): number | null {
  let earned = 0, all = 0
  for (const { id, points } of questions) {
    const got = scores[id]
    if (got === null || got === undefined) return null
    earned += got; all += points
  }
  return all ? round2(earned / all * 100) : 0
}
