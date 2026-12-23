// Reads the first sheet of an .xlsx file in the browser (SPEC 4). The file is never uploaded; only the rows the person
// confirms go to the server, like pasted ones. Load this module with import() so the unzip code stays out of the app's bundle.
import { unzipSync } from 'fflate'

const MAX_BYTES = 30 * 1024 * 1024

/** The sheet's cells as text, row by row, without empty rows. Throws an Indonesian message when the file cannot be read. */
export async function readFirstSheet(file: File): Promise<string[][]> {
  if (file.size > 5 * 1024 * 1024) throw new Error('Berkas terlalu besar. Paling besar 5 MB.')
  let files: Record<string, Uint8Array>
  try {
    files = unzipSync(new Uint8Array(await file.arrayBuffer()), {
      filter: entry => {
        if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(entry.name)) return false
        if (entry.originalSize > MAX_BYTES) throw new Error('size')
        return true
      },
    })
  } catch { throw new Error('Berkas ini bukan Excel (.xlsx) yang bisa dibaca.') }
  const xml = (path: string) => files[path] ? new DOMParser().parseFromString(new TextDecoder().decode(files[path]), 'application/xml') : null
  const all = (node: Document | Element, name: string) => [...node.getElementsByTagNameNS('*', name)]
  // The workbook lists the sheets in order; its relations say which file each one is.
  const book = xml('xl/workbook.xml'), relations = xml('xl/_rels/workbook.xml.rels')
  const first = book && all(book, 'sheet')[0]
  const relationId = first && [...first.attributes].find(a => a.localName === 'id' && a.name !== 'id')?.value
  const target = relations && all(relations, 'Relationship').find(r => r.getAttribute('Id') === relationId)?.getAttribute('Target')
  const sheet = target ? xml(target.startsWith('/') ? target.slice(1) : `xl/${target}`) : null
  if (!sheet) throw new Error('Berkas ini bukan Excel (.xlsx) yang bisa dibaca.')
  const joined = (node: Element) => all(node, 't').filter(t => t.parentElement?.localName !== 'rPh').map(t => t.textContent ?? '').join('')
  const shared = xml('xl/sharedStrings.xml')
  const strings = shared ? all(shared, 'si').map(joined) : []
  return all(sheet, 'row').map(row => {
    const cells: string[] = []
    all(row, 'c').forEach((cell, order) => {
      const letters = /^[A-Z]+/.exec(cell.getAttribute('r') ?? '')?.[0]
      const at = letters ? [...letters].reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0) - 1 : order
      if (at > 200) return
      const value = all(cell, 'v')[0]?.textContent ?? '', type = cell.getAttribute('t')
      cells[at] = (type === 's' ? strings[Number(value)] ?? '' : type === 'inlineStr' ? joined(cell) : value).trim()
    })
    return Array.from(cells, cell => cell ?? '')
  }).filter(row => row.some(Boolean))
}
