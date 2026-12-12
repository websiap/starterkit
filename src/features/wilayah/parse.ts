// Reads cahyadsn's SQL dumps (docs/wilayah/SPEC.md, "Source data") as data, never as SQL: only the two-string tuples
// of `INSERT INTO <table> (<columns>) VALUES` blocks, and the `note`/`purpose` and `last edit` lines of the header
// comment. Every other statement (DROP, CREATE, SET, COMMIT) is skipped; anything that looks like data where it does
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

const INSERT = /^INSERT\s+INTO\s+`?(\w+)`?\s*\(([^)]*)\)\s*(VALUES)?\s*$/i
// One tuple per line: two single-quoted strings, quotes doubled inside, no backslash escapes (the source has none).
const TUPLE = /^\(\s*'((?:[^'\\]|'')*)'\s*,\s*'((?:[^'\\]|'')*)'\s*\)\s*([,;])$/
const HEADER = /^(note|purpose|last edit)\s*:\s*(.*?)\s*$/i

function parseTuples(text: string, table: string, columns: [string, string]): SourceFile<[string, string]> {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  const meta: SourceMeta = { note: null, lastEdit: null }
  const rows: [string, string][] = []
  // 'sql' between statements, 'comment' inside /* */, 'values' expecting the VALUES keyword, 'tuples' inside a block.
  let state: 'sql' | 'comment' | 'values' | 'tuples' = 'sql'
  let seenData = false
  const fail = (index: number, why: string): never => {
    throw new SourceError(`${table}.sql baris ${index + 1}: ${why}`)
  }

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim()
    if (state === 'comment') {
      if (!seenData) readHeader(line, meta)
      if (line.includes('*/')) state = 'sql'
      continue
    }
    if (state === 'tuples') {
      if (line === '') continue
      const match = TUPLE.exec(line)
      if (!match && INSERT.test(line)) fail(index, 'perintah INSERT sebelumnya tidak selesai (tidak ada ;).')
      if (!match) fail(index, 'baris data tidak terbaca (harus berbentuk (\'kode\', \'nilai\'), atau ;).')
      rows.push([match![1].replaceAll("''", "'"), match![2].replaceAll("''", "'")])
      if (match![3] === ';') state = 'sql'
      continue
    }
    if (line === '' || line.startsWith('--')) continue
    if (state === 'values') {
      if (!/^VALUES$/i.test(line)) fail(index, 'setelah INSERT harus ada VALUES.')
      state = 'tuples'
      continue
    }
    if (line.startsWith('/*')) {
      if (!seenData) readHeader(line.slice(2), meta)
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

function readHeader(line: string, meta: SourceMeta) {
  const match = HEADER.exec(line.trim())
  if (!match) return
  const value = match[2] || null
  if (match[1].toLowerCase() === 'last edit') meta.lastEdit ??= value
  else meta.note ??= value
}
