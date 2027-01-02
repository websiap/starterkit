// The reference table (docs/cms/SPEC.md §7.1): which media and entries each entry's draft and published revision uses,
// so that "who uses this" reads a few rows instead of every entry. Every write that changes a revision, the published
// pointer, or a reference field's type or public flag calls `indexEntry` or `indexType` in the same transaction.
// Deleting an entry removes its rows (ON DELETE CASCADE).
import { isContainer, isRelation, leaves, type Definition, type Field } from '@/features/cms/content-types/contract'
import { activeDefinition } from '@/features/cms/content-types/server'
import { textImages } from '@/features/cms/markdown/render'
import type { MediaUse } from '@/features/cms/media/contract'
import { SEO_FIELD, type EntryData, type Seo } from './contract'

/** `field` names the place that holds the value, without row numbers: `varian.foto`. */
type Reference = { field: string; kind: 'media' | 'entry'; target: number; public: boolean }

/** What one revision uses, each target once per place. */
function referencesIn(definition: Definition, data: EntryData): Reference[] {
  const found = new Map<string, Reference>()
  for (const leaf of leaves(definition, data)) {
    const { field, value, name } = leaf
    // The images written in a text use their media like an image field does.
    const targets: unknown[] = field.type === 'markdown' ? (typeof value === 'string' ? textImages(value) : [])
      : field.type === 'gallery' || field.type === 'relations' ? (Array.isArray(value) ? value : [])
        : field.type === 'image' || field.type === 'relation' ? [value] : []
    const kind = isRelation(field) ? 'entry' : 'media'
    for (const target of targets) {
      if (typeof target !== 'number') continue
      const key = `${name} ${target}`
      // A hidden or private value is still a use (the file cannot be deleted), but visitors get nothing through it.
      found.set(key, { field: name, kind, target, public: leaf.public || found.get(key)?.public === true })
    }
  }
  return [...found.values()]
}

/** Rewrites the rows of one entry from its draft and published revisions and the active definition. */
export function indexEntry(sql: SqlStorage, entryId: number) {
  sql.exec('DELETE FROM cms_references WHERE entry_id = ?', entryId)
  const revisions = sql.exec<{ side: 'draft' | 'published'; type_id: string; data: string; seo: string | null }>(
    `SELECT 'draft' AS side, e.type_id, r.data, r.seo FROM cms_entries e JOIN cms_entry_revisions r ON r.entry_id = e.id AND r.revision = e.revision WHERE e.id = ?
     UNION ALL SELECT 'published', e.type_id, r.data, r.seo FROM cms_entries e JOIN cms_entry_revisions r ON r.entry_id = e.id AND r.revision = e.published_revision WHERE e.id = ?`,
    entryId, entryId,
  ).toArray()
  if (!revisions.length) return
  const { definition } = activeDefinition(sql, revisions[0]!.type_id)!
  for (const { side, data, seo } of revisions) {
    const references = referencesIn(definition, JSON.parse(data) as EntryData)
    const share = seo ? (JSON.parse(seo) as Seo).image : undefined
    if (share !== undefined) references.push({ field: SEO_FIELD, kind: 'media', target: share, public: true })
    for (const reference of references) {
      sql.exec('INSERT INTO cms_references (entry_id, side, field, target_kind, target_id, public) VALUES (?, ?, ?, ?, ?, ?)',
        entryId, side, reference.field, reference.kind, reference.target, reference.public ? 1 : 0)
    }
  }
}

/** Every entry of a type, after its definition changed what its data refers to, or who may see it. */
export function indexType(sql: SqlStorage, typeId: string) {
  for (const { id } of sql.exec<{ id: number }>('SELECT id FROM cms_entries WHERE type_id = ?', typeId).toArray()) indexEntry(sql, id)
}

const USES = new Set<Field['type']>(['image', 'relation', 'relations', 'markdown', 'gallery'])
/** What decides the rows: where each reference field is, whether visitors see it, and what hides it. */
function rules(fields: Field[], at: { name: string; public: boolean; showIf?: Field['showIf'] }): string[] {
  return fields.flatMap(field => {
    const here = { name: at.name + field.name, public: at.public && field.public === true, showIf: at.showIf ?? field.showIf }
    if (isContainer(field)) return rules(field.fields, { ...here, name: `${here.name}.` })
    return USES.has(field.type) ? [`${here.name} ${field.type} ${here.public} ${JSON.stringify(here.showIf)}`] : []
  })
}
const signature = (definition: Definition) => JSON.stringify(rules(definition.fields, { name: '', public: true }).sort())

/** Whether two definitions of a type read the same rows from the same data. */
export const sameReferences = (before: Definition, after: Definition) => signature(before) === signature(after)

/** Where a draft or published revision uses a media record. */
export function mediaReferences(sql: SqlStorage, mediaId: number): MediaUse[] {
  return sql.exec<{ entry: number; type: string; field: string; draft: number; published: number }>(
    `SELECT r.entry_id AS entry, e.type_id AS type, r.field, max(r.side = 'draft') AS draft, max(r.side = 'published') AS published
     FROM cms_references r JOIN cms_entries e ON e.id = r.entry_id WHERE r.target_kind = 'media' AND r.target_id = ?
     GROUP BY r.entry_id, r.field ORDER BY e.type_id, r.field, r.entry_id`, mediaId,
  ).toArray().map(row => ({ ...row, draft: row.draft === 1, published: row.published === 1 }))
}

/** How many entries use a media record. */
export const mediaUseCount = (sql: SqlStorage, mediaId: number) => sql.exec<{ uses: number }>(
  "SELECT count(DISTINCT entry_id) AS uses FROM cms_references WHERE target_kind = 'media' AND target_id = ?", mediaId,
).one().uses

/** Whether a published revision shows a media record through a public field. */
export const isPublicMedia = (sql: SqlStorage, mediaId: number) => sql.exec(
  "SELECT 1 FROM cms_references WHERE target_kind = 'media' AND target_id = ? AND side = 'published' AND public = 1 LIMIT 1", mediaId,
).toArray().length !== 0

/** The other entries, by field, whose draft or published revision points at an entry. */
export function entryReferences(sql: SqlStorage, entryId: number): { id: number; type: string; field: string }[] {
  return sql.exec<{ id: number; type: string; field: string }>(
    `SELECT DISTINCT r.entry_id AS id, e.type_id AS type, r.field FROM cms_references r JOIN cms_entries e ON e.id = r.entry_id
     WHERE r.target_kind = 'entry' AND r.target_id = ? AND r.entry_id <> ? ORDER BY e.type_id, r.field, r.entry_id`, entryId, entryId,
  ).toArray()
}
