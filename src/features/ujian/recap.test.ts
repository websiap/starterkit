import { strFromU8, unzipSync } from 'fflate'
import { expect, it } from 'vitest'
import { answerText, recapSheets } from './app/results/recap'
import { xlsxFile } from './app/results/xlsx-write'
import type { Answer, ExamQuestion, ResultRow } from './contract'
import { wordsOf } from './kinds'
import { SAMPLE } from './testing'

const answers: Answer[] = [1, [0, 2], { 0: true }, { 0: 'Denpasar', 2: 'Medan' }, [0, 2, 1, 3], { 0: 0, 1: 1 }, '3,5', { 2: 'Bell' }, '=1+1']
const questions = SAMPLE.map((question, i) => ({ ...question, id: i + 1, passage_id: null, position: i + 1, audio_id: null, audio_plays: 0 })) as unknown as ExamQuestion[]

it('writes every type of answer as somebody reads it', () => {
  expect(questions.map((question, i) => answerText(question, answers[i]))).toEqual(['B. Tokyo', 'A, C', '1. Benar; 2. -', 'Bali = Denpasar; Aceh = -; Riau = Medan', 'Telur > Pupa > Larva > Imago',
    'Paus: Mamalia; Elang: Burung; Kucing: -; Pinguin: -', '3,5', '1. -; 2. Bell', '=1+1'])
  expect(answerText(questions[0]!, undefined)).toBe('')
})
it('makes three sheets, with who was absent, and no formula from an answer', () => {
  const row: ResultRow = { id: 5, participant: 1, name: 'Budi', number: '01', group: 'X', session: 2, tries: 1, score: 87.5, seconds: 90, violations: 0, submitted_at: '2026-01-05T01:00:00.000Z', submitted_by: 'participant' }
  const page = { sessions: [{ id: 2, name: 'Pagi', phase: 'done' as const }], rows: [row], working: 0, absent: [{ name: 'Sari', number: '02', group: 'X', session: 2 }], essays: [] }
  const sheets = recapSheets(page, [row], { questions, rows: [{ id: 5, scores: { 1: 1, 9: null }, answers: Object.fromEntries(answers.map((answer, i) => [i + 1, answer])) }] }, { words: wordsOf('school'), pass: 75, places: new Map([[5, 1]]), stamp: () => 'Senin' })
  expect(sheets.map(sheet => sheet.name)).toEqual(['Nilai', 'Poin per soal', 'Jawaban'])
  expect(sheets[0]!.rows.slice(1)).toEqual([['01', 'Budi', 'X', 'Pagi', 87.5, 'Lulus', 1, 1.5, 0, 1, 'Senin'], ['02', 'Sari', 'X', 'Pagi', 'Tidak ikut']])
  expect(sheets[1]!.rows[2]!.slice(-2)).toEqual(['Menunggu', 1])
  const files = unzipSync(xlsxFile(sheets))
  expect(strFromU8(files['xl/worksheets/sheet1.xml']!)).toContain('<v>87.5</v>')
  expect(strFromU8(files['xl/worksheets/sheet3.xml']!)).toContain("'=1+1")
})
