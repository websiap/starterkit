// Reading a pasted list of people (Tambah massal). Pure, no DOM.
import { guessMapping, type ImportField } from '@/ui/paste/mapping'
import { parsePaste } from '@/ui/paste/parse'
import { normalizePhone, parseContact, type AttendeeInput } from '../../contract'

const FIELDS: ImportField[] = [
  { id: 'name', label: 'Nama', aliases: ['nama lengkap', 'nama peserta', 'nama tamu', 'peserta', 'tamu', 'name', 'full name'] },
  { id: 'email', label: 'Email', aliases: ['e-mail', 'alamat email', 'surel'] },
  { id: 'phone', label: 'WhatsApp', aliases: ['wa', 'no wa', 'nomor wa', 'no whatsapp', 'nomor whatsapp', 'telepon', 'no telepon', 'hp', 'no hp', 'nomor hp', 'phone'] },
]

/** `problem`: why the row cannot be added. `line`: its place in the paste, for messages. */
export type PastedPerson = AttendeeInput & { line: number; problem: string | null }

/** A phone as typed. Spreadsheets drop the leading 0 of a number, so it is put back. */
const phoneText = (cell: string) => /^8[\d\s-]{7,}$/.test(cell) ? `0${cell}` : cell
const isPhone = (cell: string) => normalizePhone(phoneText(cell)) !== null

/**
 * One name per line, or cells copied from a spreadsheet. A first row of headings is recognised; without one, columns
 * are told apart by what they hold (an @, a phone number, letters). "1. " before a name is dropped.
 */
export function readPeople(text: string): PastedPerson[] {
  const rows = parsePaste(text).map((cells, index) => ({ cells: cells.map((cell) => cell.trim()), line: index + 1 })).filter(({ cells }) => cells.some(Boolean))
  if (!rows.length) return []
  const mapping = guessMapping(FIELDS, rows[0]!.cells)
  const headed = Object.values(mapping).some((column) => column !== null)
  const body = headed ? rows.slice(1) : rows
  const columns = Array.from({ length: Math.max(...rows.map(({ cells }) => cells.length)) }, (_, i) => i)
  const pick = (id: string, test: (cell: string) => boolean) => {
    if (mapping[id] !== null && mapping[id] !== undefined) return
    const taken = Object.values(mapping)
    mapping[id] = columns.find((i) => !taken.includes(i) && body.some(({ cells }) => test(cells[i] ?? ''))) ?? null
  }
  if (!headed) { pick('email', (cell) => cell.includes('@')); pick('phone', isPhone) }
  pick('name', (cell) => /\p{L}/u.test(cell))
  return body.map(({ cells, line }) => {
    const cell = (id: string) => mapping[id] === null ? '' : cells[mapping[id]!] ?? ''
    const person = { name: cell('name').replace(/^\d+\s*[.)]\s*/, '').replace(/\s+/g, ' '), email: cell('email'), phone: phoneText(cell('phone')) }
    const parsed = parseContact(person, 'peserta')
    return typeof parsed === 'string' ? { ...person, line, problem: parsed } : { ...parsed, line, problem: null }
  })
}
