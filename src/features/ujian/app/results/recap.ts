// The spreadsheet of an exam's results (SPEC 11): scores, points per question, and answers. Pure.
import { TYPE_LABELS, type Answer, type Keyed, type Recap, type ResultRow, type ResultsPage } from '../../contract'
import type { Words } from '../../kinds'
import type { Sheet, SheetCell } from './xlsx-write'

/** Question text in one cell: no pictures, no line breaks. */
const plain = (text: string) => text.replace(/!\[[^\]]*\]\(file:[^)]+\)/g, '[gambar]').replace(/\[\[\d+\]\]/g, '___').replace(/\s+/g, ' ').trim()
const letter = (at: number) => String.fromCharCode(65 + at)
const at = (answer: Answer, key: number): unknown => typeof answer === 'object' ? (answer as Record<number, unknown>)[key] : undefined
/** An answer as somebody reads it: "B. Tokyo", "1. Benar; 2. Salah". '' when there is none. */
export function answerText({ type, content }: Keyed, answer: Answer | undefined): string {
  if (answer === undefined) return ''
  const rows = (list: string[]) => list.map((text, i) => `${i + 1}. ${text || '-'}`).join('; ')
  switch (type) {
    case 'single': return typeof answer === 'number' && content.options[answer] ? `${letter(answer)}. ${plain(content.options[answer].t)}` : ''
    case 'multiple': return Array.isArray(answer) ? answer.map(letter).join(', ') : ''
    case 'truefalse': return rows(content.rows.map((_, i) => at(answer, i) === true ? 'Benar' : at(answer, i) === false ? 'Salah' : ''))
    case 'match': return content.pairs.map((pair, i) => `${plain(pair.l)} = ${plain(String(at(answer, i) ?? '-'))}`).join('; ')
    case 'order': return Array.isArray(answer) ? answer.map(place => plain(content.items[place] ?? '')).join(' > ') : ''
    case 'category': return content.items.map((item, i) => `${plain(item.t)}: ${plain(content.groups[at(answer, i) as number] ?? '-')}`).join('; ')
    case 'blank': return rows(content.blanks.map((_, i) => String(at(answer, i + 1) ?? '')))
    case 'short': case 'essay': return typeof answer === 'string' ? answer : ''
  }
}
export const minutes = (seconds: number) => Math.round(seconds / 6) / 10

type Extra = { words: Words; pass: number | null; places: Map<number, number>; stamp: (iso: string) => string }
export function recapSheets(page: ResultsPage, rows: ResultRow[], recap: Recap, { words, pass, places, stamp }: Extra): Sheet[] {
  const sessions = new Map(page.sessions.map(session => [session.id, session.name])), detail = new Map(recap.rows.map(row => [row.id, row]))
  const sorted = [...rows].sort((a, b) => a.group.localeCompare(b.group, 'id') || a.name.localeCompare(b.name, 'id')), who = (row: ResultRow): SheetCell[] => [row.number, row.name, row.group]
  const head = ['Nomor', 'Nama', words.group], headings = recap.questions.map((question, i) => `${i + 1}. ${plain(question.body).slice(0, 60)}`)
  return [
    { name: 'Nilai', widths: [14, 30, 16, 16, 10, 12, 10, 14, 12, 10, 20], rows: [[...head, 'Sesi', 'Nilai', ...(pass === null ? [] : ['Keterangan']), 'Peringkat', 'Waktu (menit)', 'Pelanggaran', 'Percobaan', 'Dikumpulkan'],
      ...sorted.map(row => [...who(row), sessions.get(row.session) ?? '', row.score ?? 'Menunggu koreksi', ...(pass === null ? [] : [row.score === null ? '' : row.score >= pass ? 'Lulus' : 'Belum lulus']), places.get(row.id) ?? '', minutes(row.seconds), row.violations, row.tries, stamp(row.submitted_at)]),
      ...page.absent.map(person => [person.number, person.name, person.group, sessions.get(person.session) ?? '', 'Tidak ikut'])] },
    { name: 'Poin per soal', widths: [14, 30, 16, ...headings.map(() => 14), 10], rows: [[...head, ...headings, 'Jumlah'], ['', 'Poin paling tinggi', '', ...recap.questions.map(question => question.points), recap.questions.reduce((sum, question) => sum + question.points, 0)],
      ...sorted.map(row => { const got = recap.questions.map(question => detail.get(row.id)?.scores[question.id] ?? null); return [...who(row), ...got.map(points => points ?? 'Menunggu'), Math.round(got.reduce<number>((sum, points) => sum + (points ?? 0), 0) * 100) / 100] })] },
    { name: 'Jawaban', widths: [14, 30, 16, ...headings.map(() => 28)], rows: [[...head, ...headings], ['', 'Tipe', '', ...recap.questions.map(question => TYPE_LABELS[question.type])], ...sorted.map(row => [...who(row), ...recap.questions.map(question => answerText(question, detail.get(row.id)?.answers[question.id]))])] },
  ]
}
