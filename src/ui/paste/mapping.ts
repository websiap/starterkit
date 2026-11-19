// Matching pasted columns to an import's fields. Pure; used by PasteImport.

export type ImportField = {
  id: string
  label: string
  required?: boolean
  /** Other header names that mean this field, matched ignoring case, spaces, and punctuation. */
  aliases?: string[]
  /** One line on what to put there ("Kosongkan untuk akun utama"). */
  hint?: string
}

/** One mapped row: field id → cell text, as the person pasted it. */
export type ImportRecord = Record<string, string>

/** A problem in a row (its index in the records sent), on one field or the whole row. */
export type ImportIssue = { row: number; field?: string; message: string }

const normal = (text: string) => text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g, '')

/** The column each field most likely reads from, by its label, id, or aliases; each column is used once. */
export function guessMapping(fields: ImportField[], headers: string[]): Record<string, number | null> {
  const taken = new Set<number>()
  const mapping: Record<string, number | null> = {}
  for (const field of fields) {
    const names = [field.label, field.id, ...(field.aliases ?? [])].map(normal)
    const index = headers.findIndex((header, i) => !taken.has(i) && names.includes(normal(header)))
    mapping[field.id] = index >= 0 ? index : null
    if (index >= 0) taken.add(index)
  }
  return mapping
}
