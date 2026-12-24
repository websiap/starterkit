// The Excel template: one question per row, for every type (SPEC 6). Pure.
import { TYPE_LABELS, type Contents, type QuestionType } from './contract'
import { answersIn, placesIn, problemOf, takeBlanks, type Found, type FoundQuestion } from './import-text'

const PARTS = 12
export const TEMPLATE_HEAD = ['Tipe', 'Pertanyaan', ...Array.from({ length: PARTS }, (_, i) => `Isi ${i + 1}`), 'Kunci', 'Poin', 'Pembahasan', 'Tag']
const example = (type: QuestionType, body: string, parts: string[], key = '', points = 1, explanation = '', tags = '') => [TYPE_LABELS[type], body, ...Array.from({ length: PARTS }, (_, i) => parts[i] ?? ''), key, points, explanation, tags]
export const TEMPLATE_ROWS: (string | number)[][] = [
  example('single', 'Ibu kota Jepang adalah …', ['Kyoto', 'Tokyo', 'Osaka', 'Nara'], 'B', 1, 'Tokyo menjadi ibu kota sejak 1868.', 'geografi, mudah'),
  example('multiple', 'Manakah yang termasuk energi terbarukan?', ['Matahari', 'Batu bara', 'Angin', 'Minyak bumi'], 'A, C', 2),
  example('truefalse', 'Tentukan benar atau salah.', ['Air mendidih pada 100 °C = benar', 'Es lebih berat dari air = salah'], '', 2),
  example('match', 'Pasangkan provinsi dengan ibu kotanya.', ['Bali = Denpasar', 'Aceh = Banda Aceh', 'Riau = Pekanbaru', '- = Medan'], '', 3),
  example('order', 'Urutkan daur hidup kupu-kupu.', ['Telur', 'Larva', 'Pupa', 'Imago'], '', 2),
  example('category', 'Kelompokkan hewan berikut.', ['Paus = Mamalia', 'Elang = Burung', 'Kucing = Mamalia', 'Pinguin = Burung'], '', 2),
  example('short', 'Hasil dari $7 : 2$ adalah …', [], '3,5'),
  example('blank', '[[Telepon]] ditemukan oleh [[Bell/Graham Bell]].', [], '', 2),
  example('essay', 'Jelaskan proses fotosintesis.', [], 'Menyebut cahaya, klorofil, air, dan karbon dioksida.', 5),
]

const norm = (text: string) => text.trim().toLowerCase().replace(/\s*\/\s*/g, '/').replace(/\s+/g, ' ')
const TYPES_BY_NAME = new Map<string, QuestionType>([...(Object.entries(TYPE_LABELS) as [QuestionType, string][]).map(([type, label]) => [norm(label), type] as [string, QuestionType]), ['pg', 'single'], ['pg kompleks', 'multiple'], ['benar salah', 'truefalse'], ['jodohkan', 'match'], ['urutkan', 'order'], ['kelompokkan', 'category'], ['isian', 'short'], ['esai', 'essay'], ['essay', 'essay']])
/** `kiri = kanan`, cut at the last sign with a space beside it, so a formula on the left stays whole. */
function halves(part: string): [string, string] | null {
  const spaced = part.lastIndexOf(' = '), at = spaced >= 0 ? spaced + 1 : part.lastIndexOf('=')
  return at < 0 ? null : [part.slice(0, at).trim(), part.slice(at + 1).trim()]
}

export function parseSheet(cells: string[][]): Found {
  const head = cells[0]?.map(norm) ?? [], at = (name: string) => head.indexOf(name), body = at('pertanyaan')
  if (body < 0) throw new Error('Baris pertama harus berisi judul kolom, dengan kolom Pertanyaan. Pakai contoh Excel.')
  const parts = head.flatMap((name, i) => /^isi \d+$/.test(name) ? [i] : []), columns = { type: at('tipe'), key: at('kunci'), points: at('poin'), explanation: at('pembahasan'), tags: at('tag') }
  return { passages: [], questions: cells.slice(1).map((row, i) => readRow(i + 1, { body: row[body] ?? '', parts: parts.map(place => row[place]?.trim() ?? '').filter(Boolean), type: row[columns.type] ?? '', key: row[columns.key]?.trim() ?? '', points: row[columns.points]?.trim() ?? '', explanation: row[columns.explanation] ?? '', tags: row[columns.tags] ?? '' })) }
}

function readRow(n: number, row: { type: string; body: string; parts: string[]; key: string; points: string; explanation: string; tags: string }): FoundQuestion {
  const { body, blanks } = takeBlanks(row.body.trim()), named = TYPES_BY_NAME.get(norm(row.type)), { parts, key } = row
  const type = named ?? (blanks.length ? 'blank' : parts.length ? 'single' : key ? 'short' : 'essay')
  const base = { body, explanation: row.explanation.trim(), points: row.points ? Number(row.points.replace(',', '.')) : 1, tags: row.tags.split(',').map(tag => tag.trim()).filter(Boolean), passage: null }
  const done = (content: Contents[QuestionType], problem: string | null = null, as = type): FoundQuestion => { const question = { ...base, type: as, content }; return { ...question, n, problem: problem ?? (row.type.trim() && !named ? `Tipe "${row.type.trim()}" tidak dikenal.` : problemOf(question)) } }
  const pairs = parts.map(halves), broken = pairs.some(pair => !pair || !pair[1])
  switch (type) {
    case 'single': case 'multiple': {
      const right = key ? placesIn(key, parts) : null, options = parts.map((t, i) => ({ t, ...(right?.includes(i) ? { ok: true } : {}) }))
      return done({ options }, !key ? 'Kunci belum ada.' : right ? null : 'Kunci tidak cocok dengan pilihan.', !named && right && right.length > 1 ? 'multiple' : type)
    }
    case 'truefalse': {
      const read = pairs.map((pair, i) => ({ t: pair?.[0] ?? parts[i]!, word: pair?.[1].toLowerCase() ?? '' }))
      return done({ rows: read.map(({ t, word }) => ({ t, ok: /^(b|benar)$/.test(word) })) }, read.some(({ word }) => !/^(b|benar|s|salah)$/.test(word)) ? 'Tulis setiap pernyataan seperti: pernyataan = benar.' : null)
    }
    case 'match': return done({ pairs: pairs.flatMap(pair => pair && pair[0] && pair[0] !== '-' ? [{ l: pair[0], r: pair[1] }] : []), extra: pairs.flatMap(pair => pair && (!pair[0] || pair[0] === '-') ? [pair[1]] : []) }, broken ? 'Tulis setiap pasangan seperti: kiri = kanan.' : null)
    case 'order': return done({ items: parts })
    case 'category': { const groups = [...new Set(pairs.flatMap(pair => pair ? [pair[1]] : []))]; return done({ groups, items: pairs.map((pair, i) => ({ t: pair?.[0] ?? parts[i]!, g: groups.indexOf(pair?.[1] ?? '') })) }, broken ? 'Tulis setiap item seperti: item = kelompok.' : null) }
    case 'short': return done({ answers: answersIn(key) }, key ? null : 'Kunci belum ada.')
    case 'blank': return done({ blanks })
    case 'essay': return done({ rubric: key })
  }
}
