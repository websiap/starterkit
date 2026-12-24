// Item analysis (SPEC 12): how hard each question is, whether it tells the strong from the weak, and which options nobody takes. Pure.
import type { Analysis, Answers, ExamQuestion, ItemFigures } from './contract'

/** Fewer tries than this say too little about `gap` and about options. */
export const ENOUGH = 30
/** Nearly nobody right is only worth a look once a few have tried. */
const SOME = 10
export const easeLabel = (ease: number) => ease < 0.3 ? 'Sulit' : ease <= 0.7 ? 'Sedang' : 'Mudah'
export const gapLabel = (gap: number) => gap >= 0.4 ? 'Sangat baik' : gap >= 0.3 ? 'Baik' : gap >= 0.2 ? 'Cukup' : gap >= 0 ? 'Kurang' : 'Periksa kunci jawaban'

type Tried = { id: number; score: number | null; scores: Record<string, number | null>; answers: Answers }
/** Two decimals, so the label always fits the number beside it; never -0. */
const round = (value: number) => Math.round(value * 100) / 100 || 0
const mean = (list: readonly number[]) => list.reduce((sum, value) => sum + value, 0) / list.length

export function analyse(questions: readonly ExamQuestion[], tries: readonly Tried[]): Analysis {
  const scored = tries.filter(row => row.score !== null).sort((a, b) => b.score! - a.score! || a.id - b.id), part = Math.max(1, Math.round(scored.length * 0.27))
  return { count: tries.length, items: questions.map((question, i): ItemFigures => {
    const { id, type, body, points } = question, shares = (rows: readonly Tried[]) => rows.flatMap(row => typeof row.scores[id] === 'number' ? [row.scores[id] / points] : [])
    const known = shares(tries), count = known.length, ease = count ? mean(known) : null
    const gap = scored.length >= ENOUGH ? round(mean(shares(scored.slice(0, part))) - mean(shares(scored.slice(-part)))) : null
    // Full points for an essay are rare without anything being wrong, so its average counts.
    const right = type === 'essay' ? ease : count ? known.filter(share => share >= 1).length / count : null
    return {
      id, n: i + 1, type, body, count, empty: tries.filter(row => row.answers[id] === undefined).length, ease: ease === null ? null : round(ease), scored: scored.length, gap,
      options: type === 'single' ? question.content.options.map((option, at) => { const chosen = tries.filter(row => row.answers[id] === at).length; return { t: option.t, ok: !!option.ok, chosen, idle: !option.ok && tries.length >= ENOUGH && chosen / tries.length < 0.05 } }) : null,
      check: gap !== null && gap < 0 ? 'gap' : right !== null && count >= SOME && right < 0.1 ? 'hard' : null,
    }
  }) }
}
