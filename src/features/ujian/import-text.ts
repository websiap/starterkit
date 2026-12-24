// Questions written as text (SPEC 6): numbered questions, lettered options, and lines such as `Kunci: B`. Word files become this
// text first (docx-read.ts). Pure.
import { isError, type Contents, type QuestionType } from './contract'
import { checkQuestion, checkTags, textsOf } from './question'

/** One question as it was read. `passage`: its place in the list of passages. */
export type FoundQuestion = {
  n: number; type: QuestionType; body: string; content: Contents[QuestionType]; explanation: string; points: number; tags: string[]; passage: number | null
  /** Why it cannot be saved as it is. */
  problem: string | null
}
export type Found = { questions: FoundQuestion[]; passages: { title: string; body: string }[] }

/** What the Word reader writes where it found something it cannot read. */
export const LOST_FORMULA = '[rumus]', LOST_PICTURE = '[gambar]'

/** Several accepted answers between slashes; a fraction such as 1/2 is one answer. */
export const answersIn = (text: string): string[] => /^\s*[-+]?\d+\s*\/\s*\d+\s*$/.test(text) ? [text.trim()] : text.split('/').map(part => part.trim()).filter(Boolean)
/** `[[Tokyo/Tokio]]` in a text becomes `[[1]]`, with the answers apart. */
export function takeBlanks(text: string): { body: string; blanks: string[][] } {
  const blanks: string[][] = []
  return { body: text.replace(/\[\[([^\]]*)\]\]/g, (_, inside: string) => `[[${blanks.push(answersIn(inside))}]]`), blanks }
}
/** The places of the options a key names (`B`, `A, C`, `B. Tokyo`), or null when it names something else. */
export function placesIn(key: string, options: string[]): number[] | null {
  const letters = /^\(?([A-Ha-h])(?:[.)](?:\s.*)?)?$/.exec(key.trim())?.[1] ?? (/^[A-Ha-h](?:\s*(?:,|;|&|\/|\bdan\b|\s)\s*[A-Ha-h])+$/i.test(key.trim()) ? key.replace(/dan/gi, ' ') : null)
  const places = letters === null ? [options.findIndex(option => option.trim().toLowerCase() === key.trim().toLowerCase())] : [...new Set(letters.toUpperCase().replace(/[^A-H]/g, ''))].map(letter => letter.charCodeAt(0) - 65)
  return places.length && places.every(at => at >= 0 && at < options.length) ? places.sort((a, b) => a - b) : null
}

/** The first thing wrong with a question, in the words of the editor; what only an import can have comes first. */
export function problemOf(question: Omit<FoundQuestion, 'problem' | 'n'>): string | null {
  const checked = checkQuestion(question), texts = [question.body, question.explanation, ...(isError(checked) ? [JSON.stringify(question.content)] : textsOf(checked))].join('\n')
  if (texts.includes(LOST_FORMULA)) return 'Rumus dari Word belum bisa dibaca. Tulis ulang dengan $…$.'
  if (texts.includes(LOST_PICTURE)) return 'Ada gambar dari Word yang tidak bisa dibaca. Hapus tandanya, lalu pasang gambarnya di editor.'
  const tags = checkTags(question.tags)
  return isError(checked) ? checked.error : isError(tags) ? tags.error : null
}

type Raw = { n: number; body: string[]; options: { letter: string; text: string[] }[]; key: string[] | null; explanation: string[]; points: string | null; tags: string | null; passage: number | null
  /** The last number of a list inside the question. */
  list: number }
const QUESTION = /^\s*(\d{1,3})\s*[.)]\s*(.*)$/, OPTION = /^\s*([A-Ha-h])\s*[.)]\s+(.*)$/, LINE = /^\s*(kunci(?:\s+jawaban)?|jawaban|pembahasan|poin|skor|bobot|tags?)\s*:\s*(.*)$/i
const PASSAGE = /^\s*bacaan\s+(?:untuk\s+)?(?:soal\s+)?(?:nomor\s+|no\.?\s*)?(\d{1,3})(?:\s*(?:-|–|—|s\.?d\.?|sampai|dan)\s*(\d{1,3}))?\s*:?\s*(.*)$/i
const joined = (lines: string[]) => lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()

export function parseQuestions(text: string): Found {
  const raws: Raw[] = [], passages: { from: number; to: number; body: string[] }[] = []
  let now: Raw | null = null, reading: (typeof passages)[number] | null = null, into: string[] = []
  // Options often stand beside each other, between tabs or wide gaps.
  const lines = text.replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').split('\n').flatMap(line => /^\s*[A-H]\s*[.)]\s/.test(line) ? line.split(/(?:\t+\s*| {2,})(?=[A-H]\s*[.)]\s)/) : line.split(/\t+\s*(?=[A-H]\s*[.)]\s)/))
  for (const line of lines) {
    const passage = PASSAGE.exec(line)
    if (passage) {
      reading = { from: Number(passage[1]), to: Number(passage[2] ?? passage[1]), body: passage[3] ? [passage[3]] : [] }
      passages.push(reading); into = reading.body; now = null
      continue
    }
    const numbered = QUESTION.exec(line), n = Number(numbered?.[1])
    // In a question without options or key yet, "1." begins a list and "2." goes on with it. Otherwise the next number, or any
    // number after a complete question, is a new one.
    const listed = numbered && now && !now.options.length && now.key === null && (n === 1 || (now.list > 0 && n === now.list + 1))
    if (listed) { now!.list = n; into.push(line); continue }
    if (numbered && (reading && !now ? n === reading.from : !now || n === now.n + 1 || now.options.length > 0 || now.key !== null)) {
      now = { n, body: [numbered[2]!], options: [], key: null, explanation: [], points: null, tags: null, passage: reading && n >= reading.from && n <= reading.to ? passages.indexOf(reading) : null, list: 0 }
      if (reading && now.passage === null) reading = null
      raws.push(now); into = now.body
      continue
    }
    if (!now) { if (reading) into.push(line); continue }
    const named = LINE.exec(line)
    if (named) {
      const name = named[1]!.toLowerCase(), rest = named[2]!
      if (name.startsWith('kunci') || name === 'jawaban') into = now.key = [rest]
      else if (name === 'pembahasan') into = now.explanation = [rest]
      else { if (name.startsWith('tag')) now.tags = rest; else now.points = rest; into = [] }
      continue
    }
    const option = OPTION.exec(line), letter = option?.[1]!.toUpperCase()
    if (option && now.key === null && !now.explanation.length) {
      // "a. b. c." may be statements of the question, with the options "A. B. C." after them.
      if (now.options.length && letter === 'A') { now.body.push(...now.options.map(old => `${old.letter}. ${old.text.join('\n')}`)); now.options = [] }
      if (letter === 'A' || now.options.length) { const made: Raw['options'][number] = { letter: option[1]!, text: [option[2]!] }; now.options.push(made); into = made.text; continue }
    }
    into.push(line)
  }
  return {
    questions: raws.map(raw => finish(raw)),
    passages: passages.map(({ from, to, body }) => { const text = joined(body), first = text.split('\n')[0]!.replace(/!\[[^\]]*\]\([^)]*\)|[*$`]/g, '').trim(); return { title: first.length > 60 ? `${first.slice(0, 59).trimEnd()}…` : first || `Bacaan soal ${from}${to > from ? `–${to}` : ''}`, body: text } }),
  }
}

function finish(raw: Raw): FoundQuestion {
  const { body, blanks } = takeBlanks(joined(raw.body)), options = [...raw.options].sort((a, b) => a.letter.localeCompare(b.letter, 'id', { sensitivity: 'base' })), key = raw.key && joined(raw.key)
  const base = { n: raw.n, body, explanation: joined(raw.explanation), points: raw.points === null ? 1 : Number(raw.points.trim().replace(',', '.')), tags: (raw.tags ?? '').split(',').map(tag => tag.trim()).filter(Boolean), passage: raw.passage }
  const done = (type: QuestionType, content: Contents[QuestionType], problem: string | null = null): FoundQuestion => { const question = { ...base, type, content }; return { ...question, problem: problem ?? problemOf(question) } }
  if (options.length) {
    const texts = options.map(option => joined(option.text)), right = key ? placesIn(key, texts) : null, content = { options: texts.map((t, i) => ({ t, ...(right?.includes(i) ? { ok: true } : {}) })) }
    if (options.some((option, i) => option.letter.toUpperCase().charCodeAt(0) !== 65 + i)) return done('single', content, 'Huruf pilihan tidak urut. Mulai dari A, tanpa ada yang terlewat.')
    return done(right && right.length > 1 ? 'multiple' : 'single', content, !key ? 'Kunci belum ada.' : right ? null : 'Kunci tidak cocok dengan pilihan.')
  }
  if (blanks.length) return done('blank', { blanks })
  if (raw.key) return done('short', { answers: answersIn(key!) }, key ? null : 'Kunci belum ada.')
  return done('essay', { rubric: '' })
}
