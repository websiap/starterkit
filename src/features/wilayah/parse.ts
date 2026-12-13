// Reads cahyadsn's SQL dumps (docs/wilayah/SPEC.md, "Source data") as data, never as SQL: only the tuples (quoted
// strings and plain numbers) of `INSERT INTO <table> (<columns>) VALUES` blocks, and the `note`/`purpose` (with its
// continuation lines) and `last edit` lines of the header comment. Every other statement (DROP, CREATE, SET, COMMIT) is skipped; anything that looks like data where it does
// not belong is an error naming the line. Pure: used by the build script and by tests.

export type SourceMeta = { note: string | null; lastEdit: string | null }
export type SourceFile<Row> = { meta: SourceMeta; rows: Row[] }

/** A source file the parser refuses. The message is Indonesian: the build prints it to whoever updates the data. */
export class SourceError extends Error {}

/** `wilayah.sql`: `[code, name]` per region, in file order. */
export const parseRegions = (text: string): SourceFile<[code: string, name: string]> =>
  parseTuples(text, 'wilayah', ['kode', 'nama'])

/** `wilayah_kodepos.sql`: `[village code, postal code]` per desa, in file order. */
export const parsePostalCodes = (text: string): SourceFile<[code: string, postal: string]> =>
  parseTuples(text, 'wilayah_kodepos', ['kode', 'kodepos'])

export type AreaRow = [code: string, name: string, area: number]
export type PopulationRow = [code: string, name: string, male: number, female: number, total: number]

/** `wilayah_luas.sql`: `[code, name, km²]` per provinsi and kabupaten/kota, in file order. Codes as written. */
export function parseAreas(text: string): SourceFile<AreaRow> {
  const { meta, rows } = parseTuples(text, 'wilayah_luas', ['kode', 'nama', 'luas'])
  return {
    meta,
    rows: rows.map(([code, name, area]) => {
      const value = Number(area)
      if (!/^\d+(\.\d+)?$/.test(area) || !(value > 0)) throw new SourceError(`wilayah_luas.sql: luas ${code} (${area}) bukan angka positif.`)
      return [code, name, value]
    }),
  }
}

/** `wilayah_penduduk.sql`: `[code, name, pria, wanita, total]`, code `0` being Indonesia, in file order. */
export function parsePopulation(text: string): SourceFile<PopulationRow> {
  const { meta, rows } = parseTuples(text, 'wilayah_penduduk', ['kode', 'nama', 'pria', 'wanita', 'total'])
  return {
    meta,
    rows: rows.map(([code, name, ...counts]) => {
      if (!counts.every(count => /^\d+$/.test(count))) throw new SourceError(`wilayah_penduduk.sql: jumlah penduduk ${code} bukan bilangan bulat.`)
      const [male, female, total] = counts.map(Number) as [number, number, number]
      return [code, name, male, female, total]
    }),
  }
}

const INSERT = /^INSERT\s+INTO\s+`?(\w+)`?\s*\(([^)]*)\)\s*(VALUES)?\s*$/i
// One tuple per line, `(...)` then `,` or `;`; inside, single-quoted strings (quotes doubled, no backslash escapes: the
// sources have none) or plain numbers, separated by commas.
const TUPLE = /^\((.*)\)\s*([,;])$/
const VALUE = /\s*(?:'((?:[^'\\]|'')*)'|(-?\d+(?:\.\d+)?))\s*(,|$)/y
const HEADER = /^(note|purpose|last edit)\s*:\s*(.*?)\s*$/i
// Any `key :` line or a rule of `=` ends the continuation lines of a note.
const HEADER_KEY = /^([a-z][a-z ]*:|=+$)/i

/** The values of one tuple's inside (`'11.01','Aceh',123.4`), as text; null when it is not `count` values. */
function valuesOf(inside: string, count: number): string[] | null {
  const values: string[] = []
  VALUE.lastIndex = 0
  while (values.length < count) {
    const match = VALUE.exec(inside)
    if (!match) return null
    values.push(match[1] !== undefined ? match[1].replaceAll("''", "'") : match[2]!)
    if (match[3] === '') break
  }
  return values.length === count && VALUE.lastIndex === inside.length ? values : null
}

function parseTuples<Row extends string[]>(text: string, table: string, columns: string[]): SourceFile<Row> {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const meta: SourceMeta = { note: null, lastEdit: null }
  const header = { inNote: false }
  const rows: Row[] = []
  // 'sql' between statements, 'comment' inside /* */, 'values' expecting the VALUES keyword, 'tuples' inside a block.
  let state: 'sql' | 'comment' | 'values' | 'tuples' = 'sql'
  let seenData = false
  const fail = (index: number, why: string): never => {
    throw new SourceError(`${table}.sql baris ${index + 1}: ${why}`)
  }

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim()
    if (state === 'comment') {
      if (!seenData) readHeader(line, meta, header)
      if (line.includes('*/')) state = 'sql'
      continue
    }
    if (state === 'tuples') {
      if (line === '') continue
      const match = TUPLE.exec(line)
      if (!match && INSERT.test(line)) fail(index, 'perintah INSERT sebelumnya tidak selesai (tidak ada ;).')
      const values = match && valuesOf(match[1]!, columns.length)
      if (!values) fail(index, `baris data tidak terbaca (harus berbentuk (${columns.join(', ')}), lalu , atau ;).`)
      rows.push(values as Row)
      if (match![2] === ';') state = 'sql'
      continue
    }
    if (line === '' || line.startsWith('--')) continue
    if (state === 'values') {
      if (!/^VALUES$/i.test(line)) fail(index, 'setelah INSERT harus ada VALUES.')
      state = 'tuples'
      continue
    }
    if (line.startsWith('/*')) {
      if (!seenData) readHeader(line.slice(2), meta, header)
      if (!line.includes('*/', 2)) state = 'comment'
      continue
    }
    if (line.startsWith('(')) fail(index, 'data di luar perintah INSERT.')
    const insert = INSERT.exec(line)
    if (insert) {
      const found = insert[2].replace(/[`\s]/g, '').toLowerCase()
      if (insert[1].toLowerCase() !== table || found !== columns.join(',')) {
        fail(index, `berisi tabel ${insert[1]} (${found}), bukan ${table} (${columns.join(',')}). Apakah filenya tertukar?`)
      }
      seenData = true
      state = insert[3] ? 'tuples' : 'values'
    }
    // Any other statement (DROP, CREATE and its column lines, SET, ALTER, START, COMMIT) carries no data.
  }
  if (state === 'tuples' || state === 'values') throw new SourceError(`${table}.sql: perintah INSERT terakhir tidak selesai (tidak ada ;).`)
  if (!rows.length) throw new SourceError(`${table}.sql tidak berisi data ${table}.`)
  return { meta, rows }
}

function readHeader(line: string, meta: SourceMeta, header: { inNote: boolean }) {
  const text = line.replace(/\*\/.*$/, '').trim()
  // Lines under a note that are not a `key :` line continue it (`wilayah_luas.sql` names its second source there).
  if (header.inNote && text && !HEADER_KEY.test(text)) { meta.note = `${meta.note} ${text}`; return }
  header.inNote = false
  const match = HEADER.exec(text)
  if (!match) return
  const value = match[2] || null
  if (match[1].toLowerCase() === 'last edit') { meta.lastEdit ??= value; return }
  if (meta.note === null && value !== null) { meta.note = value; header.inNote = true }
}
