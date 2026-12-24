import { ArrowLeftRight, Boxes, CheckCheck, CircleDot, ListOrdered, SquareCheckBig, SquarePen, TextCursorInput, Text, type LucideIcon } from 'lucide-react'
import type { BankQuestion, QuestionType, Used } from '../../contract'

export const TYPE_ICONS: Record<QuestionType, LucideIcon> = { single: CircleDot, multiple: SquareCheckBig, truefalse: CheckCheck, match: ArrowLeftRight, order: ListOrdered, category: Boxes, short: TextCursorInput, blank: SquarePen, essay: Text }

/** A question in the editor. The content is loose while it is written; `checkQuestion` says what is wrong on saving. */
export type Draft = Omit<BankQuestion, 'id' | 'used' | 'type' | 'content'> & { id: number | null; type: QuestionType; content: Record<string, any> }
const four = () => ({ options: ['', '', '', ''].map(t => ({ t })) })
const EMPTY: Record<QuestionType, () => Draft['content']> = {
  single: four, multiple: four, truefalse: () => ({ rows: [{ t: '', ok: true }, { t: '', ok: false }] }), match: () => ({ pairs: [{ l: '', r: '' }, { l: '', r: '' }], extra: [] }),
  order: () => ({ items: ['', '', ''] }), category: () => ({ groups: ['', ''], items: [{ t: '', g: -1 }, { t: '', g: -1 }] }), short: () => ({ answers: [''] }), blank: () => ({ blanks: [] }), essay: () => ({ rubric: '' }),
}
export const newDraft = (type: QuestionType): Draft => ({ id: null, type, body: '', content: EMPTY[type](), explanation: '', points: 1, tags: [], passage_id: null, audio_id: null, audio_plays: 0, active: true })
export const draftOf = ({ used: _, ...question }: BankQuestion): Draft => structuredClone(question)

/** The drafts that would lose something, as a sentence; '' when none. */
export function usedText({ titles, others }: Used, start: string): string {
  const names = [...titles, ...(others ? [`${others} ujian pengajar lain`] : [])]
  return names.length ? `${start}: ${names.join(', ')}.` : ''
}
export const join = (list: Used[]): Used => ({ titles: [...new Set(list.flatMap(used => used.titles))], others: Math.max(0, ...list.map(used => used.others)) })
