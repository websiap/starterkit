// How a message names content to the owner (SPEC §7.2): by title, or address when it has none, and by the labels of
// its type and field, never by number. Runs in the Durable Object.
import type { Definition } from '@/features/cms/content-types/contract'
import { activeDefinition } from '@/features/cms/content-types/server'
import { SEO_FIELD, SEO_IMAGE_LABEL, type EntryData } from './contract'

/** At most this many are named and the rest counted, which also bounds the rows a message reads. */
const NAMED = 5
const LIST = new Intl.ListFormat('id-ID', { type: 'conjunction' })

export function listNamed<T>(items: T[], name: (item: T) => string): string {
  const named = items.slice(0, NAMED).map(name)
  if (items.length > NAMED) named.push(`${items.length - NAMED} lainnya`)
  return LIST.format(named)
}

/** An entry's draft title in quotes, or its address. */
export function quotedTitle(sql: SqlStorage, titleField: string, id: number): string {
  const row = sql.exec<{ slug: string; data: string }>(
    'SELECT e.slug, r.data FROM cms_entries e JOIN cms_entry_revisions r ON r.entry_id = e.id AND r.revision = e.revision WHERE e.id = ?', id,
  ).one()
  const title = (JSON.parse(row.data) as EntryData)[titleField]
  return `“${typeof title === 'string' && title ? title : row.slug}”`
}

/** The places that use something: `Produk “Kopi” (Foto) dan Artikel “Seduh” (Isi)`. */
export function listUses(sql: SqlStorage, uses: { entry: number; type: string; field: string }[]): string {
  const definitions = new Map<string, Definition>()
  return listNamed(uses, ({ entry, type, field }) => {
    let definition = definitions.get(type)
    if (!definition) definitions.set(type, definition = activeDefinition(sql, type)!.definition)
    const label = field === SEO_FIELD ? SEO_IMAGE_LABEL : definition.fields.find(candidate => candidate.name === field)?.label
    return `${definition.label} ${quotedTitle(sql, definition.titleField, entry)}${label ? ` (${label})` : ''}`
  })
}
