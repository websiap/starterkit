// Importing questions from text, Word, and Excel (SPEC 6, TC-09).
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { accountSession } from '../../../tests/helpers'
import type { BankPage } from './contract'
import { readWord } from './docx-read'
import { TEMPLATE_HEAD, TEMPLATE_ROWS, parseSheet } from './import-sheet'
import { answersIn, parseQuestions, placesIn } from './import-text'
import { bootstrapAdmin, call, db, inDb, json, ok } from './testing'

const read = (text: string) => parseQuestions(text).questions
const right = (content: unknown) => (content as { options: { t: string; ok?: boolean }[] }).options.flatMap(option => option.ok ? [option.t] : [])

describe('text (TC-09)', () => {
  it('reads every format of the SPEC', () => {
    const { questions, passages } = parseQuestions(`Bacaan untuk soal 1-2:
Kopi luwak berasal dari biji kopi.

Harganya mahal.

1. Mengapa mahal?
Pilih yang paling tepat.
A. Pahit
B. Sedikit
Kunci: B
Tag: Ekonomi, mudah
Pembahasan: Lihat kalimat kedua.
Lanjutannya.

2) Hewan apa?
Kunci: luwak / musang

3. Energi terbarukan?
a) Matahari
b) Batu bara
c) Angin
Kunci jawaban: a dan c
Poin: 2

4. Ibu kota Jepang adalah [[Tokyo/Tokio]], sejak [[1868]].
5. Jelaskan hutan bakau.
Poin: 5`)
    expect(questions.map(({ n, type, problem, points, passage }) => [n, type, problem, points, passage])).toEqual([[1, 'single', null, 1, 0], [2, 'short', null, 1, 0], [3, 'multiple', null, 2, null], [4, 'blank', null, 1, null], [5, 'essay', null, 5, null]])
    expect(questions[0]).toMatchObject({ body: 'Mengapa mahal?\nPilih yang paling tepat.', tags: ['Ekonomi', 'mudah'], explanation: 'Lihat kalimat kedua.\nLanjutannya.', content: { options: [{ t: 'Pahit' }, { t: 'Sedikit', ok: true }] } })
    expect(questions[1]!.content).toEqual({ answers: ['luwak', 'musang'] })
    expect(right(questions[2]!.content)).toEqual(['Matahari', 'Angin'])
    expect(questions[3]).toMatchObject({ body: 'Ibu kota Jepang adalah [[1]], sejak [[2]].', content: { blanks: [['Tokyo', 'Tokio'], ['1868']] } })
    expect(passages).toEqual([{ title: 'Kopi luwak berasal dari biji kopi.', body: 'Kopi luwak berasal dari biji kopi.\n\nHarganya mahal.' }])
  })

  it('names each problem and keeps the others', () => {
    const problems = read(`1. Tanpa kunci
A. x
B. y
2. Kunci di luar pilihan
A. x
B. y
Kunci: D
3. Rumus [rumus]
Kunci: 1
4. Satu pilihan
A. x
Kunci: A
5. Poin salah
Kunci: a
Poin: 0
6. Terlewat
A. x
C. y
Kunci: A
7. Gambar [gambar]
8. Banyak tag
Tag: a, b, c, d, e, f
9.
Kunci: a
10. Baik`).map(question => question.problem)
    expect(problems).toEqual(['Kunci belum ada.', 'Kunci tidak cocok dengan pilihan.', 'Rumus dari Word belum bisa dibaca. Tulis ulang dengan $…$.', 'Isi paling sedikit dua pilihan.', 'Poin harus antara 1 dan 100.', 'Huruf pilihan tidak urut. Mulai dari A, tanpa ada yang terlewat.',
      'Ada gambar dari Word yang tidak bisa dibaca. Hapus tandanya, lalu pasang gambarnya di editor.', 'Paling banyak 5 tag untuk satu soal.', 'Pertanyaan wajib diisi.', null])
  })

  it('tells lists inside a question from questions and options', () => {
    const [first, second, third] = read('1. Perhatikan:\n1. air\n2. api\n3. tanah\nYang padat adalah …\nA. 1\nB. 3\nKunci: B\n2. Pernyataan:\na. satu\nb. dua\nMana yang benar?\nA. hanya a\nB. hanya b\nKunci: A\n3. Dua kolom\nA. w\tC. y\nB. x\tD. z\nKunci: C')
    expect(first!.body).toContain('1. air')
    expect(second!.problem).toBeNull()
    expect(right(second!.content)).toEqual(['hanya a'])
    expect((third!.content as { options: { t: string }[] }).options.map(option => option.t)).toEqual(['w', 'x', 'y', 'z'])
    expect(right(third!.content)).toEqual(['y'])
    expect(read('Judul ulangan\nKelas X\n1. Satu\nKunci: a\nBagian kedua\n1. Lagi satu\nKunci: b').map(question => question.body)).toEqual(['Satu', 'Lagi satu'])
  })

  it('reads keys as people write them', () => {
    const options = ['Kyoto', 'Tokyo', 'Osaka']
    for (const [key, places] of [['B', [1]], ['b.', [1]], ['B. Tokyo', [1]], ['tokyo', [1]], ['A, C', [0, 2]], ['c & a', [0, 2]], ['A dan C', [0, 2]], ['A C', [0, 2]], ['D', null], ['Nara', null], ['A, D', null]] as const) expect(placesIn(key, options), key).toEqual(places)
    expect([answersIn('1/2'), answersIn('a / b/'), answersIn('3,5')]).toEqual([['1/2'], ['a', 'b'], ['3,5']])
  })
})

const P = (inside: string, list?: [number, number]) => `<w:p>${list ? `<w:pPr><w:numPr><w:ilvl w:val="${list[0]}"/><w:numId w:val="${list[1]}"/></w:numPr></w:pPr>` : ''}${inside}</w:p>`, R = (text: string, look = '') => `<w:r>${look ? `<w:rPr><w:vertAlign w:val="${look}"/></w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`
const word = (body: string, more: Record<string, Uint8Array> = {}) => zipSync({ 'word/document.xml': strToU8(`<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`), ...more })

describe('Word (TC-09)', () => {
  it('brings the picture and warns about the equation', () => {
    const png = new Uint8Array([137, 80, 78, 71])
    const { text, pictures } = readWord(word(P(R('1. Gambar apa ini?')) + P('<w:r><w:drawing><a:blip r:embed="rId5"/></w:drawing></w:r>') + P(R('Kunci: kucing &amp; anjing')) + P(R('2. Hitung ') + '<m:oMath><m:r><m:t>x</m:t></m:r></m:oMath>') + P(R('Kunci: 4')),
      { 'word/_rels/document.xml.rels': strToU8('<Relationships><Relationship Id="rId5" Target="media/image1.png"/></Relationships>'), 'word/media/image1.png': png }))
    expect([...pictures].map(([name, blob]) => [name, blob.type, blob.size])).toEqual([['gambar-001', 'image/png', 4]])
    const [one, two] = read(text)
    expect(one).toMatchObject({ body: 'Gambar apa ini?\n\n![](file:gambar-001)', problem: null, content: { answers: ['kucing & anjing'] } })
    expect(two!.problem).toBe('Rumus dari Word belum bisa dibaca. Tulis ulang dengan $…$.')
  })

  it('writes out automatic numbers and letters, powers, and tables', () => {
    const levels = '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="upperLetter"/></w:lvl>'
    const { text } = readWord(word([P(R('Luas = r') + R('2', 'superscript') + R(' dan H') + R('2', 'subscript') + R('O, a') + R('ab', 'superscript'), [0, 1]), P(R('satu'), [1, 1]), P(R('dua'), [1, 1]), P(R('Kunci: A')), P(R('Tabel'), [0, 1]), '<w:tbl><w:tr><w:tc>' + P(R('a')) + '</w:tc><w:tc>' + P(R('b')) + '</w:tc></w:tr></w:tbl>', P(R('tiga'), [1, 1]), P(R('empat'), [1, 1]), P(R('Kunci: B')), P(''), P(R('Baru'), [0, 2])].join(''),
      { 'word/numbering.xml': strToU8(`<w:numbering><w:abstractNum w:abstractNumId="0">${levels}</w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num></w:numbering>`) }))
    expect(text).toBe('1. Luas = r² dan H₂O, a$^{ab}$\nA. satu\nB. dua\nKunci: A\n2. Tabel\n\n| a | b |\n\nA. tiga\nB. empat\nKunci: B\n\n1. Baru')
    expect(read(text).map(({ type, problem }) => [type, problem])).toEqual([['single', null], ['single', null], ['essay', null]])
  })

  it('refuses another file', () => {
    expect(() => readWord(new Uint8Array([1, 2, 3]))).toThrow('Berkas ini bukan Word (.docx) yang bisa dibaca.')
    expect(() => readWord(zipSync({ 'xl/workbook.xml': strToU8('<x/>') }))).toThrow('bukan Word')
  })
})

describe('Excel (TC-09)', () => {
  const cells = (rows: (string | number)[][]) => [TEMPLATE_HEAD, ...rows.map(row => row.map(String))]
  it('reads its own template, one question of every type', () => {
    const { questions } = parseSheet(cells(TEMPLATE_ROWS))
    expect(questions.map(question => question.problem)).toEqual(Array(9).fill(null))
    expect(questions.map(question => question.type)).toEqual(['single', 'multiple', 'truefalse', 'match', 'order', 'category', 'short', 'blank', 'essay'])
    expect(questions[2]!.content).toEqual({ rows: [{ t: 'Air mendidih pada 100 °C', ok: true }, { t: 'Es lebih berat dari air', ok: false }] })
    expect(questions[3]!.content).toEqual({ pairs: [{ l: 'Bali', r: 'Denpasar' }, { l: 'Aceh', r: 'Banda Aceh' }, { l: 'Riau', r: 'Pekanbaru' }], extra: ['Medan'] })
    expect(questions[5]!.content).toEqual({ groups: ['Mamalia', 'Burung'], items: [{ t: 'Paus', g: 0 }, { t: 'Elang', g: 1 }, { t: 'Kucing', g: 0 }, { t: 'Pinguin', g: 1 }] })
  })
  it('names what is wrong in a row', () => {
    const row = (type: string, body: string, part: string, key = '') => [type, body, part, 'y', ...Array(10).fill(''), key, '', '', '']
    expect(parseSheet(cells([row('Tebak', 'x', 'a', 'A'), row('Benar/salah', 'x', 'a'), row('Menjodohkan', 'x', 'a'), row('Pilihan ganda', 'x', 'a'), row('', 'x', 'a', 'A, B')])).questions.map(({ type, problem }) => [type, problem])).toEqual([
      ['single', 'Tipe "Tebak" tidak dikenal.'], ['truefalse', 'Tulis setiap pernyataan seperti: pernyataan = benar.'], ['match', 'Tulis setiap pasangan seperti: kiri = kanan.'], ['single', 'Kunci belum ada.'], ['multiple', null]])
    expect(() => parseSheet([['a', 'b']])).toThrow('kolom Pertanyaan')
  })
})

describe('saving', () => {
  it('saves all or none, with each passage once, and only in one\'s own bank', async () => {
    const { cookie, user } = await bootstrapAdmin(), bank = ok(await db().ujianBankCreate(user.id, { name: 'Bank', subject: '' })).id, other = await accountSession(cookie, 'guru', 'member')
    const send = (body: unknown, who = cookie) => call(`/api/ujian/banks/${bank}/import`, { method: 'POST', cookie: who, body }), count = () => inDb(({ storage }) => storage.sql.exec<{ n: number }>('SELECT (SELECT count(*) FROM ujian_questions) + (SELECT count(*) FROM ujian_passages) AS n').one().n)
    const found = parseQuestions('Bacaan untuk soal 1-2:\nTeks\n1. Satu\nKunci: a\n2. Dua\n3. Tiga\nTag: Mudah')
    expect((await send(found, other)).status).toBe(404)
    const bad = await send({ ...found, questions: [...found.questions, { ...found.questions[0], body: '' }] })
    expect([bad.status, await json(bad)]).toEqual([400, { error: 'Soal ke-4: Pertanyaan wajib diisi.' }])
    expect((await send({ ...found, passages: [{ title: 'x', body: '' }] })).status).toBe(400)
    // The second passage is refused: the first must not stay behind.
    for (const title of ['', 'x'.repeat(101)]) expect((await send({ questions: found.questions.map((question, i) => ({ ...question, passage: i % 2 })), passages: [{ title: 'x', body: 'Teks' }, { title, body: 'Teks' }] })).status).toBe(400)
    expect((await send({ questions: Array(201).fill(found.questions[0]), passages: [] })).status).toBe(400)
    expect((await send({ questions: [{ ...found.questions[0], body: '![](file:gambar-001)' }], passages: [] })).status).toBe(400)
    expect(await count()).toBe(0)
    expect(await json(send(found))).toEqual({ questions: 3, passages: 1 })
    const page = await json<BankPage>(call(`/api/ujian/banks/${bank}`, { cookie }))
    expect(page.questions.map(({ body, tags, passage_id }) => [body, tags, passage_id])).toEqual([['Satu', [], page.passages[0]!.id], ['Dua', [], page.passages[0]!.id], ['Tiga', ['mudah'], null]])
  })
})
