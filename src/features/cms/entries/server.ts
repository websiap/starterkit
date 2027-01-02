// Entries and their revisions (docs/cms/SPEC.md §1 "Slugs", "Relations", "Deleting entries", and §2). cms_entries holds
// identity and routing: the working draft's revision, slug, and parent, and the published revision's. The draft is
// always the highest revision. Every check and the write that depends on it run in one synchronous call.
import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import { fieldAt, fieldPath, isContainer, leaves, pathLabel, publicData, rowWord, type Definition, type DefinitionConflict, type Field, isRelation, setAt } from '@/features/cms/content-types/contract'
import { activeDefinition } from '@/features/cms/content-types/server'
import { textImages } from '@/features/cms/markdown/render'
import { mediaExists } from '@/features/cms/media/server'
import { firstSegment } from '@/features/cms/templates/contract'
import {
  RESERVED_SEGMENTS, SLUG, SLUG_MAX, parseEntryData, slugify,
  SEO_DESCRIPTION_MAX, SEO_IMAGE_LABEL,
  type Entry, type EntryData, type EntryInput, type EntryRevision, type EntryStatus, type EntrySummary, type FieldErrors, type RevisionAction, type Seo,
} from './contract'
import { listNamed, listUses, quotedTitle } from './names'
import { entryReferences, indexEntry } from './references'
import { keepOldAddresses } from '@/features/cms/site/redirects'
import { isHomePage, removeFromMenus } from '@/features/cms/site/server'

type EntryRow = {
  id: number; type_id: string; revision: number; slug: string; parent_id: number | null
  published_revision: number | null; published_slug: string | null; published_parent_id: number | null
  first_published_at: string | null; created_at: string; updated_at: string
}
type RevisionRow = {
  revision: number; schema_version: number; slug: string; parent_id: number | null; data: string; seo: string | null
  action: RevisionAction; created_at: string; username: string | null
}
export type Routing = { slug: string; parent: number | null; data: EntryData; seo: Seo | null }
const seoOf = (stored: string | null): Seo | null => stored ? JSON.parse(stored) as Seo : null

/** Field errors. `clash` is the entry that has the address: the message names it, tools work with its number. */
export type Refused = { errors: FieldErrors; clash?: number }
export type WriteResult = { entry: Entry } | Refused | { conflict: Entry }
export type DeleteBlock = { children: number[]; references: { entry: number; type: string; field: string }[] }

const STATUS = `CASE WHEN e.published_revision IS NULL THEN 'draft' WHEN e.published_revision = e.revision THEN 'published' ELSE 'changed' END`
const statusOf = (row: EntryRow): EntryStatus =>
  row.published_revision === null ? 'draft' : row.published_revision === row.revision ? 'published' : 'changed'

const entryRow = (sql: SqlStorage, id: number) => sql.exec<EntryRow>('SELECT * FROM cms_entries WHERE id = ?', id).toArray()[0]

/** A stored revision as the input that would write it again. */
const inputOf = (row: RevisionRow): EntryInput => ({ slug: row.slug, parent: row.parent_id, data: JSON.parse(row.data) as EntryData, seo: seoOf(row.seo) ?? {} })
/** A save that does not send the search settings keeps those of the draft it replaces. */
const keepSeo = (input: EntryInput, draft: RevisionRow): EntryInput => input.seo ? input : { ...input, seo: seoOf(draft.seo) ?? {} }

function revisionRow(sql: SqlStorage, entryId: number, revision: number): RevisionRow | undefined {
  return sql.exec<RevisionRow>(
    `SELECT r.revision, r.schema_version, r.slug, r.parent_id, r.data, r.seo, r.action, r.created_at, u.username
     FROM cms_entry_revisions r LEFT JOIN users u ON u.id = r.created_by WHERE r.entry_id = ? AND r.revision = ?`, entryId, revision,
  ).toArray()[0]
}

const toRevision = (row: RevisionRow): EntryRevision => ({
  revision: row.revision, schemaVersion: row.schema_version, slug: row.slug, parent: row.parent_id,
  data: JSON.parse(row.data) as EntryData, seo: seoOf(row.seo), action: row.action, createdAt: row.created_at, createdBy: row.username,
})

export function getEntry(sql: SqlStorage, id: number): Entry | null {
  const row = entryRow(sql, id)
  if (!row) return null
  const history = sql.exec<RevisionRow>(
    `SELECT r.revision, r.schema_version, r.action, r.created_at, u.username FROM cms_entry_revisions r
     LEFT JOIN users u ON u.id = r.created_by WHERE r.entry_id = ? ORDER BY r.revision DESC`, id,
  ).toArray().map(r => ({ revision: r.revision, schemaVersion: r.schema_version, action: r.action, createdAt: r.created_at, createdBy: r.username }))
  const published = row.published_revision === null ? null : toRevision(revisionRow(sql, id, row.published_revision)!)
  return {
    id: row.id, type: row.type_id, status: statusOf(row), revision: row.revision, publishedRevision: row.published_revision,
    publishedAt: row.first_published_at, createdAt: row.created_at, updatedAt: row.updated_at,
    draft: toRevision(revisionRow(sql, id, row.revision)!), published, history,
  }
}

/** `search` is the request's query string: q (title or slug), sort (title, slug, updated_at), page, size, status. */
export function listEntries(sql: SqlStorage, typeId: string, search: string): ListPage<EntrySummary> | null {
  const active = activeDefinition(sql, typeId)
  if (!active) return null
  // The title field name matches ^[a-z][a-z0-9_]*$ (parseDefinition), so it is safe inside the JSON path.
  const table = `(SELECT e.id, e.type_id, e.slug, e.parent_id AS parent, e.revision, e.first_published_at AS publishedAt,
    e.updated_at AS updatedAt, ${STATUS} AS status, json_extract(r.data, '$.${active.definition.titleField}') AS title
    FROM cms_entries e JOIN cms_entry_revisions r ON r.entry_id = e.id AND r.revision = e.revision)`
  const spec: ListSpec = {
    search: "(coalesce(title, '') || ' ' || slug)",
    sort: { title: 'title COLLATE NOCASE', slug: 'slug', updated_at: 'updatedAt' },
    defaultSort: '-updated_at',
    facets: { status: { column: 'status', values: { draft: 'draft', published: 'published', changed: 'changed' } } },
  }
  return listPage<EntrySummary>(sql, table, 'id, title, slug, parent, status, revision, publishedAt, updatedAt', spec,
    parseListQuery(new URLSearchParams(search), spec), { where: 'type_id = ?', params: [typeId] })
}

/** Relation values that name no entry of the field's target type, and image values that name no media record. */
export function referenceErrors(sql: SqlStorage, definition: Definition, data: EntryData): FieldErrors {
  const errors: FieldErrors = {}
  for (const { field, value, path, prefix } of leaves(definition, data)) {
    const named = `${prefix}${field.label}`
    if (field.type === 'relation' && !sql.exec('SELECT 1 FROM cms_entries WHERE id = ? AND type_id = ?', value as number, field.target).toArray().length) {
      errors[path] = `${named} yang dipilih tidak ada.`
    }
    if (field.type === 'relations') {
      const gone = (value as number[]).findIndex(id => !sql.exec('SELECT 1 FROM cms_entries WHERE id = ? AND type_id = ?', id, field.target).toArray().length)
      if (gone >= 0) errors[path] = `${named}: pilihan ${gone + 1} sudah tidak ada.`
    }
    if (field.type === 'image' && !mediaExists(sql, value as number)) errors[path] = `${named} sudah tidak ada di pustaka media.`
    if (field.type === 'gallery') (value as number[]).forEach((id, index) => {
      if (!mediaExists(sql, id)) errors[`${path}.${index}`] = `${named}: gambar ${index + 1} sudah tidak ada di pustaka media.`
    })
  }
  return errors
}

/**
 * Texts holding an image that is not in the library. Only writes of an entry check this: a text from before images
 * counted as uses may name a deleted one, and that must not block a change of the type's definition.
 */
function textImageErrors(sql: SqlStorage, definition: Definition, data: EntryData): FieldErrors {
  const errors: FieldErrors = {}
  for (const { field, value, path, prefix } of leaves(definition, data)) {
    if (field.type === 'markdown' && typeof value === 'string' && !textImages(value).every(id => mediaExists(sql, id))) {
      errors[path] = `${prefix}${field.label} memuat gambar yang sudah tidak ada di pustaka media. Hapus gambar itu dari tulisan.`
    }
  }
  return errors
}

/**
 * When a type's entries sit at the site root (a `/*path` binding), the first segments of the other bindings
 * (`posts` of `/posts/:slug`) would shadow a root entry of that name: they are taken.
 */
function boundSegments(sql: SqlStorage, typeId: string): string[] {
  const patterns = sql.exec<{ pattern: string; type_id: string }>('SELECT b.pattern, t.type_id FROM cms_bindings b JOIN cms_templates t ON t.id = b.template_id').toArray()
  if (!patterns.some(row => row.type_id === typeId && row.pattern === '/*path')) return []
  return patterns.flatMap(row => firstSegment(row.pattern) ?? [])
}

/**
 * Checks a revision about to become the draft (`tree: 'draft'`) or the published revision (`tree: 'published'`) of
 * entry `id` (null for a new entry). Suggests a slug from the title field when it is empty.
 */
function checkRevision(
  sql: SqlStorage, typeId: string, definition: Definition, id: number | null, input: EntryInput, tree: 'draft' | 'published',
): { revision: Routing } | Refused {
  const parsed = parseEntryData(definition, input.data)
  const errors: FieldErrors = 'errors' in parsed ? { ...parsed.errors } : { ...textImageErrors(sql, definition, parsed.data), ...referenceErrors(sql, definition, parsed.data) }

  const seo = input.seo && Object.keys(input.seo).length ? input.seo : null
  if (seo?.description && seo.description.length > SEO_DESCRIPTION_MAX) errors.seo = `Keterangan singkat paling panjang ${SEO_DESCRIPTION_MAX} karakter.`
  else if (seo?.image !== undefined && !mediaExists(sql, seo.image)) errors.seo = `${SEO_IMAGE_LABEL} sudah tidak ada di pustaka media.`

  const title = input.data[definition.titleField]
  const slug = input.slug || (typeof title === 'string' ? slugify(title) : '')
  const parent = input.parent
  if (!slug) errors.slug = 'Alamat halaman wajib diisi.'
  else if (slug.length > SLUG_MAX || !SLUG.test(slug)) errors.slug = `Alamat halaman hanya huruf kecil, angka, dan tanda hubung, paling panjang ${SLUG_MAX} karakter.`
  else if (parent === null && (RESERVED_SEGMENTS as readonly string[]).includes(slug)) errors.slug = `Alamat “${slug}” dipakai aplikasi. Pilih alamat halaman lain.`
  else if (parent === null && boundSegments(sql, typeId).includes(slug)) errors.slug = `Alamat “${slug}” dipakai halaman lain di situs. Pilih alamat halaman lain.`

  if (parent !== null) {
    if (!definition.hierarchical) errors.parent = `${definition.label} tidak berjenjang, jadi tidak punya induk.`
    else if (parent === id) errors.parent = 'Halaman tidak bisa jadi induk dirinya sendiri.'
    else if (!sql.exec('SELECT 1 FROM cms_entries WHERE id = ? AND type_id = ?', parent, typeId).toArray().length) errors.parent = 'Induk tidak ditemukan.'
    else if (id !== null && hasAncestor(sql, parent, id, tree)) errors.parent = 'Induk ini ada di bawah halaman ini, jadi akan membentuk lingkaran.'
  }

  let clash: number | undefined
  if (!errors.slug) {
    clash = sql.exec<{ id: number }>(
      `SELECT id FROM cms_entries WHERE type_id = ? AND id IS NOT ?
       AND ((slug = ? AND parent_id IS ?) OR (published_slug = ? AND published_parent_id IS ?)) LIMIT 1`,
      typeId, id, slug, parent, slug, parent,
    ).toArray()[0]?.id
    if (clash !== undefined) errors.slug = `Alamat halaman “${slug}” sudah dipakai ${definition.label} ${quotedTitle(sql, definition.titleField, clash)}${definition.hierarchical ? ' di tingkat yang sama' : ''}.`
  }
  if (Object.keys(errors).length || 'errors' in parsed) return { errors, ...(clash === undefined ? {} : { clash }) }
  return { revision: { slug, parent, data: parsed.data, seo } }
}

/** Whether `ancestor` is `start` or above it, following draft or published parents. */
function hasAncestor(sql: SqlStorage, start: number, ancestor: number, tree: 'draft' | 'published'): boolean {
  const column = tree === 'draft' ? 'parent_id' : 'published_parent_id'
  const seen = new Set<number>()
  for (let current: number | null = start; current !== null && !seen.has(current); ) {
    if (current === ancestor) return true
    seen.add(current)
    current = sql.exec<{ parent: number | null }>(`SELECT ${column} AS parent FROM cms_entries WHERE id = ?`, current).toArray()[0]?.parent ?? null
  }
  return false
}

export function insertRevision(sql: SqlStorage, entryId: number, revision: number, schemaVersion: number, routing: Routing, action: RevisionAction, userId: number, now: string) {
  sql.exec(
    `INSERT INTO cms_entry_revisions (entry_id, revision, schema_version, slug, parent_id, data, seo, action, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, entryId, revision, schemaVersion, routing.slug, routing.parent, JSON.stringify(routing.data),
    routing.seo && JSON.stringify(routing.seo), action, userId, now,
  )
}

/** Adds a draft revision on top and points the entry's draft routing at it. */
function writeDraft(sql: SqlStorage, row: EntryRow, schemaVersion: number, routing: Routing, action: RevisionAction, userId: number, now: string) {
  insertRevision(sql, row.id, row.revision + 1, schemaVersion, routing, action, userId, now)
  sql.exec('UPDATE cms_entries SET revision = ?, slug = ?, parent_id = ?, updated_at = ? WHERE id = ?', row.revision + 1, routing.slug, routing.parent, now, row.id)
  indexEntry(sql, row.id)
}

export function createEntry(sql: SqlStorage, typeId: string, input: EntryInput, userId: number): { entry: Entry } | Refused | null {
  const active = activeDefinition(sql, typeId)
  if (!active) return null
  const checked = checkRevision(sql, typeId, active.definition, null, input, 'draft')
  if ('errors' in checked) return checked
  const now = new Date().toISOString()
  const { slug, parent } = checked.revision
  const { id } = sql.exec<{ id: number }>(
    'INSERT INTO cms_entries (type_id, revision, slug, parent_id, created_at, updated_at) VALUES (?, 1, ?, ?, ?, ?) RETURNING id', typeId, slug, parent, now, now,
  ).one()
  insertRevision(sql, id, 1, active.schemaVersion, checked.revision, 'save', userId, now)
  indexEntry(sql, id)
  return { entry: getEntry(sql, id)! }
}

/** Loads the entry for a write that names `expected`, its draft revision. */
function forWrite(sql: SqlStorage, id: number, expected: number):
  { conflict: Entry } | { row: EntryRow; active: { definition: Definition; schemaVersion: number } } | null {
  const row = entryRow(sql, id)
  if (!row) return null
  if (row.revision !== expected) return { conflict: getEntry(sql, id)! }
  return { row, active: activeDefinition(sql, row.type_id)! }
}

export function saveEntryDraft(sql: SqlStorage, id: number, input: EntryInput, expected: number, userId: number): WriteResult | null {
  const loaded = forWrite(sql, id, expected)
  if (!loaded || 'conflict' in loaded) return loaded
  const { row, active } = loaded
  const checked = checkRevision(sql, row.type_id, active.definition, id, keepSeo(input, revisionRow(sql, id, row.revision)!), 'draft')
  if ('errors' in checked) return checked
  writeDraft(sql, row, active.schemaVersion, checked.revision, 'save', userId, new Date().toISOString())
  return { entry: getEntry(sql, id)! }
}

/** Publishes the draft revision after checking it again against the active schema, slug scope, and references. */
export function publishEntry(sql: SqlStorage, id: number, expected: number): WriteResult | null {
  const loaded = forWrite(sql, id, expected)
  if (!loaded || 'conflict' in loaded) return loaded
  const { row, active } = loaded
  const draft = revisionRow(sql, id, row.revision)!
  const checked = checkRevision(sql, row.type_id, active.definition, id, inputOf(draft), 'published')
  if ('errors' in checked) return checked
  markPublished(sql, id, new Date().toISOString())
  return { entry: getEntry(sql, id)! }
}

/** Makes the draft revision the live one. The publication date is set by the first publish only. */
function markPublished(sql: SqlStorage, id: number, now: string) {
  const row = entryRow(sql, id)!
  const publish = () => sql.exec(
    `UPDATE cms_entries SET published_revision = revision, published_slug = slug, published_parent_id = parent_id, published_at = ?,
     first_published_at = COALESCE(first_published_at, ?), updated_at = ? WHERE id = ?`,
    now, now, now, id,
  )
  // Publishing at the same address, the usual case, moves nothing.
  if (row.published_revision !== null && row.published_slug === row.slug && row.published_parent_id === row.parent_id) publish()
  else keepOldAddresses(sql, id, publish)
  indexEntry(sql, id)
}

/** Both checks of "Terbitkan": what may be saved as the draft, and what may go live. Errors of both, or the revision. */
function checkForPublish(sql: SqlStorage, typeId: string, definition: Definition, id: number | null, input: EntryInput): { revision: Routing } | Refused {
  const saved = checkRevision(sql, typeId, definition, id, input, 'draft')
  const live = checkRevision(sql, typeId, definition, id, input, 'published')
  if ('errors' in saved || 'errors' in live) {
    const refused = { ...('errors' in live ? live : undefined), ...('errors' in saved ? saved : undefined) }
    return { ...refused, errors: { ...('errors' in live ? live.errors : {}), ...('errors' in saved ? saved.errors : {}) } }
  }
  return saved
}

/**
 * Saves the edits and publishes them (SPEC §7.2), or neither: both checks run before the first write. A new revision
 * is added only when something was edited.
 */
export function saveAndPublishEntry(sql: SqlStorage, id: number, input: EntryInput, expected: number, userId: number): WriteResult | null {
  const loaded = forWrite(sql, id, expected)
  if (!loaded || 'conflict' in loaded) return loaded
  const { row, active } = loaded
  const draft = revisionRow(sql, id, row.revision)!
  const checked = checkForPublish(sql, row.type_id, active.definition, id, keepSeo(input, draft))
  if ('errors' in checked) return checked
  const { slug, parent, data, seo } = checked.revision
  const edited = draft.slug !== slug || draft.parent_id !== parent || draft.data !== JSON.stringify(data)
    || draft.seo !== (seo && JSON.stringify(seo))
  const now = new Date().toISOString()
  if (edited) writeDraft(sql, row, active.schemaVersion, checked.revision, 'save', userId, now)
  // Publishing what is already live changes nothing.
  if (edited || row.published_revision !== row.revision) markPublished(sql, id, now)
  return { entry: getEntry(sql, id)! }
}

/** A new entry that is published at once, or not created at all. */
export function createAndPublishEntry(sql: SqlStorage, typeId: string, input: EntryInput, userId: number): { entry: Entry } | Refused | null {
  const active = activeDefinition(sql, typeId)
  if (!active) return null
  const checked = checkForPublish(sql, typeId, active.definition, null, input)
  if ('errors' in checked) return checked
  const created = createEntry(sql, typeId, input, userId)
  if (!created || 'errors' in created) return created
  markPublished(sql, created.entry.id, new Date().toISOString())
  return { entry: getEntry(sql, created.entry.id)! }
}

/** Takes the entry off the public site. The draft and history stay. */
export function unpublishEntry(sql: SqlStorage, id: number, expected: number): WriteResult | { home: true } | null {
  const loaded = forWrite(sql, id, expected)
  if (!loaded || 'conflict' in loaded) return loaded
  if (isHomePage(sql, id)) return { home: true }
  // Kept while it is off the site, so that publishing it again at another address still redirects.
  keepOldAddresses(sql, id, () => sql.exec(
    'UPDATE cms_entries SET published_revision = NULL, published_slug = NULL, published_parent_id = NULL, published_at = NULL, updated_at = ? WHERE id = ?',
    new Date().toISOString(), id,
  ))
  indexEntry(sql, id)
  return { entry: getEntry(sql, id)! }
}

type Values = Record<string, unknown>
const isValues = (value: unknown): value is Values => !!value && typeof value === 'object' && !Array.isArray(value)

/** A copy without what the fields no longer name, in every group and row. */
function known(fields: Field[], data: Values): Values {
  const out: Values = {}
  for (const field of fields) {
    const value = data[field.name]
    if (value === undefined) continue
    if (field.type === 'group') { if (isValues(value)) out[field.name] = known(field.fields, value) }
    else if (field.type === 'repeater') { if (Array.isArray(value) && value.every(isValues)) out[field.name] = value.map(row => known(field.fields, row)) }
    else out[field.name] = value
  }
  return out
}

/** Takes the value out that an error is about. A wrong row or picture takes its whole list along, so no row moves. */
function leaveOut(data: Values, path: string) {
  const parts = path.split('.')
  while (/^\d+$/.test(parts.at(-1)!)) parts.pop()
  const key = parts.pop()!
  const holder = parts.reduce<unknown>((value, part) => (value as Values | undefined)?.[part], data)
  if (isValues(holder)) delete holder[key]
}

/** What was left out, named by the rows it was in, in the order of the definition it was saved under. */
function lost(then: Field[], now: Field[], was: Values, kept: Values, prefix: string): string[] {
  return then.flatMap(field => {
    const value = was[field.name]
    if (value === undefined) return []
    const current = now.find(candidate => candidate.name === field.name)
    const stays = kept[field.name]
    if (current && isContainer(field) && current.type === field.type) {
      if (field.type === 'group' && isValues(value)) return lost(field.fields, current.fields, value, isValues(stays) ? stays : {}, `${prefix}${field.label}: `)
      if (field.type === 'repeater' && Array.isArray(stays)) {
        return (value as Values[]).flatMap((row, index) => lost(field.fields, current.fields, row, stays[index] as Values, `${prefix}${rowWord(field)} ${index + 1}: `))
      }
    }
    return stays === undefined ? [`${prefix}${field.label}`] : []
  })
}

/** What of a past revision the active schema still takes, and the names of what it does not. */
function stillFitting(sql: SqlStorage, typeId: string, definition: Definition, past: { schema_version: number }, data: Record<string, unknown>) {
  const kept = known(definition.fields, data)
  const parsed = parseEntryData(definition, kept)
  // An error without a value is "required": the restore then fails and names the field.
  if ('errors' in parsed) for (const path of Object.keys(parsed.errors)) leaveOut(kept, path)
  const then = JSON.parse(sql.exec<{ definition: string }>(
    'SELECT definition FROM cms_schema_revisions WHERE type_id = ? AND version = ?', typeId, past.schema_version,
  ).one().definition) as Definition
  return { data: kept, leftOut: lost(then.fields, definition.fields, data, kept, '') }
}

/** Copies what still fits of a past revision into a new draft, checked against the active schema. It does not publish it. */
export function restoreEntryRevision(sql: SqlStorage, id: number, revision: number, expected: number, userId: number): WriteResult | { entry: Entry; leftOut: string[] } | { error: 'revision_not_found' } | null {
  const loaded = forWrite(sql, id, expected)
  if (!loaded || 'conflict' in loaded) return loaded
  const { row, active } = loaded
  const past = revisionRow(sql, id, revision)
  if (!past) return { error: 'revision_not_found' }
  const input = inputOf(past)
  const { data, leftOut } = stillFitting(sql, row.type_id, active.definition, past, input.data)
  const checked = checkRevision(sql, row.type_id, active.definition, id, { ...input, data }, 'draft')
  if ('errors' in checked) return checked
  writeDraft(sql, row, active.schemaVersion, checked.revision, 'restore', userId, new Date().toISOString())
  return { entry: getEntry(sql, id)!, leftOut }
}

type Reference = { id: number; field: string; onDelete: 'restrict' | 'clear'; type: string }

/** Entries whose draft or published revision points at `target` through a relation field, with that field's rule. */
function referencesTo(sql: SqlStorage, target: EntryRow): Reference[] {
  const definitions = new Map<string, Definition>()
  return entryReferences(sql, target.id).flatMap(({ id, type, field: name }) => {
    if (!definitions.has(type)) definitions.set(type, activeDefinition(sql, type)!.definition)
    const field = fieldAt(definitions.get(type)!, name)
    return field && isRelation(field) && field.target === target.type_id ? [{ id, type, field: name, onDelete: field.onDelete ?? 'restrict' }] : []
  })
}

/** Removes `target` from the place `path` names, in every row on the way. A group left empty goes; a row stays. */
function clearAt(holder: EntryData, [name, ...rest]: string[], target: number): boolean {
  const value = holder[name!]
  if (!rest.length) {
    // One of a list of relations goes; the others stay.
    if (Array.isArray(value) && (value as unknown[]).includes(target)) {
      const left = (value as number[]).filter(id => id !== target)
      if (left.length) holder[name!] = left
      else delete holder[name!]
      return true
    }
    if (value !== target) return false
    delete holder[name!]
    return true
  }
  if (Array.isArray(value)) return (value as EntryData[]).map(row => clearAt(row, rest, target)).includes(true)
  if (!value || typeof value !== 'object') return false
  const cleared = clearAt(value, rest, target)
  if (cleared && !Object.keys(value).length) delete holder[name!]
  return cleared
}

/**
 * Removes `fields` that point at `target` from an entry: a new published revision first (when it had the value),
 * then a new draft on top. History keeps the old values.
 */
function clearReferences(sql: SqlStorage, id: number, fields: string[], target: number, userId: number, now: string) {
  const row = entryRow(sql, id)!
  /** The revision without the target, and whether it had it. */
  const strip = (revision: RevisionRow): Routing & { had: boolean } => {
    const data = JSON.parse(revision.data) as EntryData
    const had = fields.map(field => clearAt(data, field.split('.'), target)).includes(true)
    return { slug: revision.slug, parent: revision.parent_id, data, seo: seoOf(revision.seo), had }
  }
  const draft = revisionRow(sql, id, row.revision)!
  let next = row.revision + 1
  let publishedRevision = row.published_revision
  if (row.published_revision !== null) {
    const shared = row.published_revision === row.revision
    const published = shared ? draft : revisionRow(sql, id, row.published_revision)!
    const cleared = strip(published)
    if (cleared.had) {
      insertRevision(sql, id, next, published.schema_version, cleared, 'clear', userId, now)
      publishedRevision = next
      if (shared) {
        sql.exec('UPDATE cms_entries SET revision = ?, published_revision = ?, updated_at = ? WHERE id = ?', next, next, now, id)
        return
      }
      next += 1
    }
  }
  insertRevision(sql, id, next, draft.schema_version, strip(draft), 'clear', userId, now)
  sql.exec('UPDATE cms_entries SET revision = ?, published_revision = ?, updated_at = ? WHERE id = ?', next, publishedRevision, now, id)
}

/** Deletes an entry and its revisions, after the children and relation `onDelete` rules. */
export function deleteEntry(sql: SqlStorage, id: number, expected: number, userId: number):
  { deleted: true; cleared: number[] } | { blocked: DeleteBlock; named: string } | { conflict: Entry } | { home: true } | null {
  const row = entryRow(sql, id)
  if (!row) return null
  if (row.revision !== expected) return { conflict: getEntry(sql, id)! }
  if (isHomePage(sql, id)) return { home: true }
  const children = sql.exec<{ id: number }>('SELECT id FROM cms_entries WHERE (parent_id = ? OR published_parent_id = ?) AND id <> ? ORDER BY id', id, id, id).toArray().map(r => r.id)
  const references = referencesTo(sql, row)
  const restricted = references.filter(reference => reference.onDelete === 'restrict')
  if (children.length || restricted.length) {
    const blocked = { children, references: restricted.map(r => ({ entry: r.id, type: r.type, field: r.field })) }
    if (!children.length) return { blocked, named: listUses(sql, blocked.references) }
    const { titleField } = activeDefinition(sql, row.type_id)!.definition
    return { blocked, named: listNamed(children, child => quotedTitle(sql, titleField, child)) }
  }
  const now = new Date().toISOString()
  const byEntry = new Map<number, string[]>()
  for (const reference of references) byEntry.set(reference.id, [...(byEntry.get(reference.id) ?? []), reference.field])
  for (const [entryId, fields] of byEntry) {
    clearReferences(sql, entryId, fields, id, userId, now)
    indexEntry(sql, entryId)
  }
  removeFromMenus(sql, id)
  sql.exec('DELETE FROM cms_entries WHERE id = ?', id)
  return { deleted: true, cleared: [...byEntry.keys()].sort((a, b) => a - b) }
}

function deleteAt(holder: EntryData, [name, ...rest]: string[]) {
  if (rest.length) deleteAt(holder[name!] as EntryData, rest)
  else delete holder[name!]
}

/** A published entry as public code may see it: public fields only, relations only to published entries. */
export type PublishedEntry = { id: number; type: string; slug: string; path: string; publishedAt: string; data: EntryData }

/**
 * Finds a published entry by slug, or by slug chain for a hierarchical type. Never reads drafts: an ancestor that is
 * not published hides its descendants.
 */
export function findPublishedEntry(sql: SqlStorage, typeId: string, path: string): PublishedEntry | null {
  const active = activeDefinition(sql, typeId)
  if (!active) return null
  const segments = path.split('/')
  if (!active.definition.hierarchical && segments.length !== 1) return null
  let row: EntryRow | undefined
  for (const segment of segments) {
    row = sql.exec<EntryRow>(
      'SELECT * FROM cms_entries WHERE type_id = ? AND published_revision IS NOT NULL AND published_slug = ? AND published_parent_id IS ?',
      typeId, segment, row?.id ?? null,
    ).toArray()[0]
    if (!row) return null
  }
  const revision = revisionRow(sql, row!.id, row!.published_revision!)!
  const data: EntryData = publicData(active.definition, JSON.parse(revision.data) as EntryData)
  const published = (id: unknown) => sql.exec('SELECT 1 FROM cms_entries WHERE id = ? AND published_revision IS NOT NULL', id as number).toArray().length > 0
  // Relations to entries that are not published are left out, wherever they are.
  for (const { field, value, path } of leaves(active.definition, data)) {
    if (field.type === 'relation' && !published(value)) deleteAt(data, path.split('.'))
    if (field.type === 'relations') {
      const live = (value as number[]).filter(published)
      if (!live.length) deleteAt(data, path.split('.'))
      else setAt(data, path, live)
    }
  }
  return { id: row!.id, type: typeId, slug: row!.published_slug!, path, publishedAt: row!.first_published_at!, data }
}

/**
 * What existing entries say about activating `next` over `before` (the content type dry run). A removed or retyped
 * field that holds values, or a value the new rules reject, needs a migration.
 */
export function entryConflicts(sql: SqlStorage, before: Definition, next: Definition): DefinitionConflict[] {
  const rows = sql.exec<{ id: number; draft: string; published: string | null }>(
    `SELECT e.id, d.data AS draft, p.data AS published FROM cms_entries e
     JOIN cms_entry_revisions d ON d.entry_id = e.id AND d.revision = e.revision
     LEFT JOIN cms_entry_revisions p ON p.entry_id = e.id AND p.revision = e.published_revision
     WHERE e.type_id = ? ORDER BY e.id`, before.id,
  ).toArray()
  const byField = new Map<string, { entries: Set<number>; example: string }>()
  for (const row of rows) {
    for (const json of [row.draft, row.published]) {
      if (json === null) continue
      const data = JSON.parse(json) as EntryData
      const parsed = parseEntryData(next, data)
      const errors = 'errors' in parsed ? parsed.errors : referenceErrors(sql, next, parsed.data)
      for (const [path, message] of Object.entries(errors)) {
        // Rows of one field are one conflict.
        const field = fieldPath(path)
        const hit = byField.get(field) ?? { entries: new Set<number>(), example: message }
        hit.entries.add(row.id)
        byField.set(field, hit)
      }
    }
  }

  const conflicts: DefinitionConflict[] = []
  for (const [field, { entries, example }] of byField) {
    const ids = [...entries]
    const now = fieldAt(next, field)
    const was = fieldAt(before, field)
    const label = pathLabel(next, field) ?? pathLabel(before, field) ?? field
    const message = !now
      ? `Field “${label}” dihapus, padahal ${ids.length} entri masih punya nilai. Ini perlu migrasi.`
      : was && was.type !== now.type
        ? `Jenis field “${label}” berubah, padahal ${ids.length} entri punya nilai. Ini perlu migrasi.`
        : `${ids.length} entri tidak cocok dengan aturan baru field “${label}”. Contoh: ${example}`
    conflicts.push({ field, message, entries: ids })
  }

  if (before.hierarchical && !next.hierarchical) {
    const nested = sql.exec<{ id: number }>(
      'SELECT id FROM cms_entries WHERE type_id = ? AND (parent_id IS NOT NULL OR published_parent_id IS NOT NULL) ORDER BY id', before.id,
    ).toArray().map(r => r.id)
    if (nested.length) conflicts.push({ message: `${nested.length} entri punya induk, jadi hierarchical tidak bisa dimatikan.`, entries: nested })
  }
  return conflicts
}
