// Templates, their revisions, route bindings, and the public data a template receives (docs/cms/SPEC.md §3 and §5).
// Public resolution reads only published templates and published entries. Preview is a separate, admin-only path.
import { leaves, publicData, type Definition, type DefinitionConflict, type Field } from '@/features/cms/content-types/contract'
import { activeDefinition, activeDefinitions } from '@/features/cms/content-types/server'
import type { EntryData, Seo } from '@/features/cms/entries/contract'
import {
  PATTERN, checkLayout, firstSegment, listSettings, relatedSources, parseTemplateDocument,
  type Binding, type ListOrder, type Node, type Template, type TemplateError, type TemplateRevision, type TemplateSummary, type View,
} from './contract'
import type { HomeChoice, PageHead, SiteFrame } from '@/features/cms/site/contract'
import { firstText } from '@/features/cms/site/describe'
import { offsetOf } from '@/features/cms/site/look'
import { listAddress, storedHome } from '@/features/cms/site/server'
import { listBackLink } from './standard'
import { publicSettings } from '@/features/settings/read'

type TemplateRow = { id: string; type_id: string; view: View; revision: number; published_revision: number | null; published_at: string | null; created_at: string; updated_at: string }
type RevisionRow = { revision: number; layout: string; action: TemplateRevision['action']; created_at: string; username: string | null }

const statusOf = (row: TemplateRow) => row.published_revision === null ? 'draft' : row.published_revision === row.revision ? 'published' : 'changed'
const templateRow = (sql: SqlStorage, id: string) => sql.exec<TemplateRow>('SELECT * FROM cms_templates WHERE id = ?', id).toArray()[0]
const summary = (row: TemplateRow): TemplateSummary => ({
  id: row.id, type: row.type_id, view: row.view, status: statusOf(row), revision: row.revision, publishedRevision: row.published_revision, updatedAt: row.updated_at,
})

function revisionRow(sql: SqlStorage, id: string, revision: number): RevisionRow | undefined {
  return sql.exec<RevisionRow>(
    `SELECT r.revision, r.layout, r.action, r.created_at, u.username FROM cms_template_revisions r LEFT JOIN users u ON u.id = r.created_by
     WHERE r.template_id = ? AND r.revision = ?`, id, revision,
  ).toArray()[0]
}
const toRevision = (row: RevisionRow): TemplateRevision => ({ revision: row.revision, layout: JSON.parse(row.layout) as Node, action: row.action, createdAt: row.created_at, createdBy: row.username })

export function listTemplates(sql: SqlStorage): TemplateSummary[] {
  return sql.exec<TemplateRow>('SELECT * FROM cms_templates ORDER BY type_id, view, id').toArray().map(summary)
}

export function getTemplate(sql: SqlStorage, id: string): Template | null {
  const row = templateRow(sql, id)
  if (!row) return null
  const history = sql.exec<RevisionRow>(
    `SELECT r.revision, r.action, r.created_at, u.username FROM cms_template_revisions r LEFT JOIN users u ON u.id = r.created_by
     WHERE r.template_id = ? ORDER BY r.revision DESC`, id,
  ).toArray().map(r => ({ revision: r.revision, action: r.action, createdAt: r.created_at, createdBy: r.username }))
  return {
    ...summary(row), publishedAt: row.published_at,
    draft: toRevision(revisionRow(sql, id, row.revision)!),
    published: row.published_revision === null ? null : toRevision(revisionRow(sql, id, row.published_revision)!),
    history,
  }
}

export type TemplateWrite = { template: Template } | { errors: TemplateError[] } | { conflict: Template }

/** Parses a template document and checks its layout against the active definition of its type. */
function checkDocument(sql: SqlStorage, value: unknown): { id: string; type: string; view: View; layout: Node } | { errors: TemplateError[] } {
  const parsed = parseTemplateDocument(value)
  if ('errors' in parsed) return parsed
  const { id, source, layout } = parsed.document
  const active = activeDefinition(sql, source.type)
  if (!active) return { errors: [{ path: 'source.type', message: `Tipe “${source.type}” tidak ada.` }] }
  const errors = checkLayout(layout, active.definition, source.view, activeDefinitions(sql))
  return errors.length ? { errors } : { id, type: source.type, view: source.view, layout }
}

function insertRevision(sql: SqlStorage, id: string, revision: number, layout: Node, action: TemplateRevision['action'], userId: number | null, now: string) {
  sql.exec('INSERT INTO cms_template_revisions (template_id, revision, layout, action, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    id, revision, JSON.stringify(layout), action, userId, now)
}

export function createTemplate(sql: SqlStorage, value: unknown, userId: number): { template: Template } | { errors: TemplateError[] } {
  const checked = checkDocument(sql, value)
  if ('errors' in checked) return checked
  if (templateRow(sql, checked.id)) return { errors: [{ path: 'id', message: `Template “${checked.id}” sudah ada. Buka template itu untuk mengubahnya.` }] }
  const now = new Date().toISOString()
  sql.exec('INSERT INTO cms_templates (id, type_id, view, revision, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)', checked.id, checked.type, checked.view, now, now)
  insertRevision(sql, checked.id, 1, checked.layout, 'save', userId, now)
  return { template: getTemplate(sql, checked.id)! }
}

function forWrite(sql: SqlStorage, id: string, expected: number): { row: TemplateRow } | { conflict: Template } | null {
  const row = templateRow(sql, id)
  if (!row) return null
  return row.revision === expected ? { row } : { conflict: getTemplate(sql, id)! }
}

/** Saves a new draft layout. The document's id and source must stay the same. Public pages do not change. */
export function saveTemplateDraft(sql: SqlStorage, id: string, value: unknown, expected: number, userId: number): TemplateWrite | null {
  const loaded = forWrite(sql, id, expected)
  if (!loaded || 'conflict' in loaded) return loaded
  const checked = checkDocument(sql, value)
  if ('errors' in checked) return checked
  const { row } = loaded
  if (checked.id !== id) return { errors: [{ path: 'id', message: `ID template tidak boleh berubah (sekarang “${id}”).` }] }
  if (checked.type !== row.type_id || checked.view !== row.view) return { errors: [{ path: 'source', message: `source tidak boleh berubah (sekarang ${row.type_id}, ${row.view}).` }] }
  const now = new Date().toISOString()
  insertRevision(sql, id, row.revision + 1, checked.layout, 'save', userId, now)
  sql.exec('UPDATE cms_templates SET revision = ?, updated_at = ? WHERE id = ?', row.revision + 1, now, id)
  return { template: getTemplate(sql, id)! }
}

/** Publishes the draft after checking it again against the active schema: an invalid draft never replaces the live one. */
export function publishTemplate(sql: SqlStorage, id: string, expected: number): TemplateWrite | null {
  const loaded = forWrite(sql, id, expected)
  if (!loaded || 'conflict' in loaded) return loaded
  const { row } = loaded
  const errors = checkLayout(JSON.parse(revisionRow(sql, id, row.revision)!.layout), activeDefinition(sql, row.type_id)!.definition, row.view, activeDefinitions(sql))
  if (errors.length) return { errors }
  const now = new Date().toISOString()
  sql.exec('UPDATE cms_templates SET published_revision = revision, published_at = ?, updated_at = ? WHERE id = ?', now, now, id)
  return { template: getTemplate(sql, id)! }
}

/** Copies a past layout into a new draft. It does not publish it, and it does not change entries. */
export function restoreTemplateRevision(sql: SqlStorage, id: string, revision: number, expected: number, userId: number): TemplateWrite | { error: 'revision_not_found' } | null {
  const loaded = forWrite(sql, id, expected)
  if (!loaded || 'conflict' in loaded) return loaded
  const { row } = loaded
  const past = revisionRow(sql, id, revision)
  if (!past) return { error: 'revision_not_found' }
  const layout = JSON.parse(past.layout) as Node
  const errors = checkLayout(layout, activeDefinition(sql, row.type_id)!.definition, row.view, activeDefinitions(sql))
  if (errors.length) return { errors }
  const now = new Date().toISOString()
  insertRevision(sql, id, row.revision + 1, layout, 'restore', userId, now)
  sql.exec('UPDATE cms_templates SET revision = ?, updated_at = ? WHERE id = ?', row.revision + 1, now, id)
  return { template: getTemplate(sql, id)! }
}

/** Published templates of a type whose bindings `next` would break (the content type dry run). */
export function templateConflicts(sql: SqlStorage, next: Definition): DefinitionConflict[] {
  const definitions = [...activeDefinitions(sql).filter(definition => definition.id !== next.id), next]
  // Also the templates of other types that show this one in a relation archive.
  const rows = sql.exec<TemplateRow & { layout: string }>(
    `SELECT t.*, r.layout FROM cms_templates t JOIN cms_template_revisions r ON r.template_id = t.id AND r.revision = t.published_revision
     WHERE t.type_id = ?1 OR r.layout LIKE '%"related.' || ?1 || '.%' ORDER BY t.id`, next.id,
  ).toArray()
  return rows.flatMap(row => {
    const errors = checkLayout(JSON.parse(row.layout), definitions.find(definition => definition.id === row.type_id)!, row.view, definitions)
    return errors.length ? [{ message: `Template terbit “${row.id}” tidak cocok lagi: ${errors[0]!.message} Ubah template dulu.`, entries: [], templates: [row.id] }] : []
  })
}

// ---- Route bindings ----------------------------------------------------------------------------------------------

type BindingRow = { id: number; pattern: string; template_id: string; type_id: string; view: View; created_at: string; username: string | null }
const BINDINGS = `SELECT b.id, b.pattern, b.template_id, t.type_id, t.view, b.created_at, u.username FROM cms_bindings b
  JOIN cms_templates t ON t.id = b.template_id LEFT JOIN users u ON u.id = b.created_by`
const toBinding = (row: BindingRow): Binding => ({ id: row.id, pattern: row.pattern, template: row.template_id, type: row.type_id, view: row.view, createdAt: row.created_at, createdBy: row.username })
const classOf = (pattern: string) => pattern.endsWith('*path') ? 2 : pattern.endsWith(':slug') ? 1 : 0

export function listBindings(sql: SqlStorage): Binding[] {
  return sql.exec<BindingRow>(`${BINDINGS} ORDER BY b.pattern`).toArray().map(toBinding)
    // A longer prefix of `*path` is tried before the root one.
    .sort((a, b) => classOf(a.pattern) - classOf(b.pattern) || (classOf(a.pattern) === 2 ? b.pattern.length - a.pattern.length : 0) || a.pattern.localeCompare(b.pattern))
}

/** Whether two patterns of the same class could answer the same path. Across classes the fixed order decides. */
function overlaps(a: string, b: string): boolean {
  if (classOf(a) !== classOf(b)) return false
  if (classOf(a) === 2) {
    // The root `*path` answers what no prefix does: pages under a prefix of their own stand beside it (SPEC §5). A page
    // of the root type cannot take that prefix as its address (`coveredPage`, and the slug check of entries).
    if (a !== b && (a === '/*path' || b === '/*path')) return false
    const [pa, pb] = [a.slice(0, -'*path'.length), b.slice(0, -'*path'.length)]
    return pa.startsWith(pb) || pb.startsWith(pa)
  }
  return a === b
}

/**
 * The page a new route would cover, by title (SPEC §7.1): a root entry of the `/*path` type, draft or published, whose
 * slug is a route's first segment. Adding `/*path` checks the routes already there; any other route checks the type
 * bound to `/*path`. Routes made before this rule are left as they are.
 */
function coveredPage(sql: SqlStorage, pattern: string, type: string): string | null {
  const bindings = listBindings(sql)
  const catchAll = pattern === '/*path'
  const pageType = catchAll ? type : bindings.find(binding => binding.pattern === '/*path')?.type
  if (!pageType) return null
  for (const other of catchAll ? bindings.map(binding => binding.pattern) : [pattern]) {
    const segment = firstSegment(other)
    if (!segment) continue
    const found = sql.exec<{ data: string }>(
      `SELECT r.data FROM cms_entries e JOIN cms_entry_revisions r ON r.entry_id = e.id
         AND r.revision = CASE WHEN e.slug = ?2 AND e.parent_id IS NULL THEN e.revision ELSE e.published_revision END
       WHERE e.type_id = ?1 AND ((e.slug = ?2 AND e.parent_id IS NULL) OR (e.published_slug = ?2 AND e.published_parent_id IS NULL AND e.published_revision IS NOT NULL))
       LIMIT 1`, pageType, segment,
    ).toArray()[0]
    if (!found) continue
    const title = (JSON.parse(found.data) as EntryData)[activeDefinition(sql, pageType)!.definition.titleField]
    return typeof title === 'string' ? title : segment
  }
  return null
}

/** Why another route or a page already has this address, or null. */
export function patternProblem(sql: SqlStorage, pattern: string, type: string): string | null {
  const bindings = listBindings(sql)
  const clash = bindings.find(binding => overlaps(binding.pattern, pattern) && binding.type !== type)
  if (clash) return `Alamat ${pattern.replace(/\/(:slug|\*path)$/, '')} sudah dipakai di situs. Pilih alamat lain.`
  const page = coveredPage(sql, pattern, type)
  return page === null ? null : `Alamat ini sudah dipakai halaman “${page}”. Pilih alamat lain.`
}

/**
 * Assigns a published template to a path pattern. The Worker has already refused patterns that a file route serves
 * (`fileRouteConflict` in bindings.ts); this checks the pattern's form, the template, and the other bindings.
 */
export function createBinding(sql: SqlStorage, pattern: string, templateId: string, userId: number): { binding: Binding } | { error: string } {
  if (!PATTERN.test(pattern)) return { error: 'Pola harus diawali “/”, berisi huruf kecil, angka, tanda hubung, lalu boleh diakhiri “:slug” atau “*path”.' }
  const template = templateRow(sql, templateId)
  if (!template) return { error: 'Template tidak ditemukan.' }
  if (template.published_revision === null) return { error: 'Template harus sudah terbit.' }
  const kind = classOf(pattern)
  if (template.view === 'list' && kind !== 0) return { error: 'Template daftar dipasang di path tetap, tanpa :slug atau *path.' }
  if (template.view === 'detail' && kind === 0) return { error: 'Template detail butuh :slug, atau *path untuk tipe berjenjang.' }
  if (kind === 2 && !activeDefinition(sql, template.type_id)!.definition.hierarchical) return { error: '*path hanya untuk tipe berjenjang.' }
  const bindings = listBindings(sql)
  const clash = bindings.find(binding => overlaps(binding.pattern, pattern))
  if (clash) return { error: `Bertabrakan dengan binding ${clash.pattern} → ${clash.template}.` }
  // A root `/:slug` answers before `/*path` for every one-segment path, so any page could share an address with it:
  // the two never go together, also when no address collides today (SPEC §7.1).
  const rival = pattern === '/:slug' ? '/*path' : pattern === '/*path' ? '/:slug' : null
  if (rival && bindings.some(binding => binding.pattern === rival)) {
    return { error: 'Route /:slug di akar situs bentrok dengan alamat halaman. Pakai awalan, misalnya /produk/:slug.' }
  }
  const page = coveredPage(sql, pattern, template.type_id)
  if (page !== null) return { error: `Alamat ini sudah dipakai halaman “${page}”. Pilih alamat lain.` }
  const { id } = sql.exec<{ id: number }>('INSERT INTO cms_bindings (pattern, template_id, created_by, created_at) VALUES (?, ?, ?, ?) RETURNING id',
    pattern, templateId, userId, new Date().toISOString()).one()
  return { binding: toBinding(sql.exec<BindingRow>(`${BINDINGS} WHERE b.id = ?`, id).one()) }
}

export const deleteBinding = (sql: SqlStorage, id: number) => sql.exec('DELETE FROM cms_bindings WHERE id = ? RETURNING id', id).toArray().length !== 0

// ---- Public data ---------------------------------------------------------------------------------------------------

type EntryRow = { id: number; type_id: string; slug: string; parent_id: number | null; data: string; seo: string | null; first_published_at: string | null; updated_at: string }
type Mode = 'published' | 'preview'
/** What a template receives for one entry. Images and relations become objects; private fields never appear. */
export type PublicRecord = Record<string, unknown> & { url: string | null }
/** `title` names the page before the site's name (`c.set('pageTitle', ...)`); null leaves the site's name alone. */
/** `site` holds the menus of the public frame (site/server.ts). */
export type RenderInput = { layout: Node; view: View; data: Record<string, unknown>; title: string | null; mode: Mode; site?: SiteFrame; head?: PageHead; pager?: Pager }
/** The page of the list `source` shown on this page, `size` entries long, at the address `path`. */
export type Pager = { source: string; size: number; page: number; next: boolean; path: string }

/** The calendar day of a stored instant, as templates bind dates (`YYYY-MM-DD`), `offset` hours east of UTC. */
const dayOf = (instant: string, offset: number) => new Date(Date.parse(instant) + offset * 3_600_000).toISOString().slice(0, 10)

// The length of a list, or the entries of a relation archive, cost a row per entry: read once and kept until the next
// write (the public settings object is replaced then).
const lists = new WeakMap<object, Map<string, number[]>>()
function keptIds(sql: SqlStorage, name: string, query: string, ...params: SqlStorageValue[]): number[] {
  const key = publicSettings(sql)
  let kept = lists.get(key)
  if (!kept) lists.set(key, kept = new Map())
  let ids = kept.get(name)
  if (!ids) kept.set(name, ids = sql.exec<{ id: number }>(query, ...params).toArray().map(row => row.id))
  return ids
}

/** Entry rows with the revision a mode shows: published revisions, or drafts for an admin preview. */
function rows(sql: SqlStorage, mode: Mode, where: string, ...params: SqlStorageValue[]): EntryRow[] {
  const [slug, parent, revision] = mode === 'published' ? ['e.published_slug', 'e.published_parent_id', 'e.published_revision'] : ['e.slug', 'e.parent_id', 'e.revision']
  return sql.exec<EntryRow>(
    `SELECT e.id, e.type_id, ${slug} AS slug, ${parent} AS parent_id, r.data, r.seo, e.first_published_at, e.updated_at FROM cms_entries e
     JOIN cms_entry_revisions r ON r.entry_id = e.id AND r.revision = ${revision} WHERE ${where}`, ...params,
  ).toArray()
}

/** The live revision of a published entry. */
export const publishedRow = (sql: SqlStorage, id: number) => rows(sql, 'published', 'e.id = ? AND e.published_revision IS NOT NULL', id)[0]

export class PublicData {
  #definitions = new Map<string, Definition>()
  #bindings: Binding[] | null = null
  #relations = new Map<number, { text: string; url: string | null } | null>()
  /** `around` is the mode of an entry's ancestors and subpages: an entry preview shows them as visitors see them. */
  constructor(private sql: SqlStorage, private mode: Mode, private around: Mode = mode) {}

  /** Read once: every list item and relation asks for it. */
  bindings() {
    return this.#bindings ??= listBindings(this.sql)
  }

  definition(type: string) {
    if (!this.#definitions.has(type)) this.#definitions.set(type, activeDefinition(this.sql, type)!.definition)
    return this.#definitions.get(type)!
  }

  /** The detail binding pattern of a type, if one exists. */
  detailPattern(type: string) {
    return this.bindings().find(b => b.type === type && b.view === 'detail')?.pattern ?? null
  }

  /**
   * What a relation to `id` shows, or null: only a published target, also in preview, so its draft never reaches a
   * template. Kept per request: the items of a list mostly share a few targets.
   */
  relation(id: number) {
    if (!this.#relations.has(id)) {
      const published = this.mode === 'published' ? this : new PublicData(this.sql, 'published')
      const target = rows(this.sql, 'published', 'e.id = ? AND e.published_revision IS NOT NULL', id)[0]
      this.#relations.set(id, target ? { text: published.title(target), url: published.url(target) } : null)
    }
    return this.#relations.get(id)!
  }

  title(row: EntryRow) {
    const value = (JSON.parse(row.data) as EntryData)[this.definition(row.type_id).titleField]
    return typeof value === 'string' ? value : row.slug
  }

  /** The slug chain from the root, or null when an ancestor has no revision in this mode (a draft ancestor hides it). */
  chain(row: EntryRow): EntryRow[] | null {
    const chain = [row]
    const seen = new Set([row.id])
    for (let parent = row.parent_id; parent !== null;) {
      const above = rows(this.sql, this.mode, 'e.id = ?' + (this.mode === 'published' ? ' AND e.published_revision IS NOT NULL' : ''), parent)[0]
      if (!above || seen.has(above.id)) return null
      chain.unshift(above); seen.add(above.id); parent = above.parent_id
    }
    return chain
  }

  url(row: EntryRow): string | null {
    const pattern = this.detailPattern(row.type_id)
    if (!pattern) return null
    if (pattern.endsWith('*path')) {
      const chain = this.chain(row)
      return chain ? pattern.replace('*path', chain.map(r => r.slug).join('/')) : null
    }
    return pattern.replace(':slug', row.slug)
  }

  record(row: EntryRow): PublicRecord {
    const definition = this.definition(row.type_id)
    const data = publicData(definition, JSON.parse(row.data) as EntryData)
    const out: PublicRecord = { url: this.url(row) }
    // The site's time zone decides the day. The settings are cached, so this reads nothing.
    if (row.first_published_at) out.published_at = dayOf(row.first_published_at, offsetOf((publicSettings(this.sql) as Record<string, unknown>)['cms.timeZone']))
    return { ...out, ...this.#shown(definition.fields, data, this.title(row)) }
  }

  /** Public values as a template reads them, in groups and rows too: pictures and relations become objects. */
  #shown(fields: Field[], data: Record<string, unknown>, title: string): Record<string, unknown> {
    const out: Record<string, unknown> = {}
    const picture = (id: unknown) => ({ url: this.mode === 'published' ? `/media/${id}` : `/api/admin/media/${id}/file`, alt: title })
    for (const field of fields) {
      const value = data[field.name]
      if (value === undefined) continue
      if (field.type === 'image') out[field.name] = picture(value)
      else if (field.type === 'gallery') out[field.name] = (value as number[]).map(id => ({ image: picture(id) }))
      else if (field.type === 'relation') {
        const target = this.relation(value as number)
        if (target) out[field.name] = target
      } else if (field.type === 'relations') {
        const targets = (value as number[]).flatMap(id => { const entry = this.relation(id); return entry ? [{ entry }] : [] })
        if (targets.length) out[field.name] = targets
      } else if (field.type === 'group') {
        const inner = this.#shown(field.fields, value as Record<string, unknown>, title)
        if (Object.keys(inner).length) out[field.name] = inner
      } else if (field.type === 'repeater') {
        const rows = (value as Record<string, unknown>[]).map(row => this.#shown(field.fields, row, title)).filter(row => Object.keys(row).length)
        if (rows.length) out[field.name] = rows
      } else out[field.name] = value
    }
    return out
  }

  /** What search engines get for an entry's page: what the owner wrote, else its first public text and image. */
  head(row: EntryRow, path: string): PageHead {
    const definition = this.definition(row.type_id)
    const data = publicData(definition, JSON.parse(row.data) as EntryData)
    const seo: Seo = row.seo ? JSON.parse(row.seo) as Seo : {}
    // The first public picture, in form order, also one inside a group, a row, or a gallery.
    const image = seo.image ?? leaves(definition, data)
      .flatMap(leaf => leaf.field.type === 'image' ? [leaf.value as number] : leaf.field.type === 'gallery' ? leaf.value as number[] : [])[0]
    return {
      path: this.url(row) ?? path, entry: row.id, article: row.type_id === 'artikel',
      description: seo.description ?? firstText(definition, data),
      ...(image === undefined || seo.hidden ? {} : { image: `/media/${image}` }),
      ...(seo.hidden ? { noindex: true } : {}),
    }
  }

  detail(row: EntryRow): PublicRecord {
    const record = this.record(row)
    if (this.definition(row.type_id).hierarchical) {
      const others = this.around === this.mode ? this : new PublicData(this.sql, this.around)
      const live = this.around === 'published'
      const crumb = (r: EntryRow) => ({ title: others.title(r), url: others.url(r) })
      // The chain above the parent as `others` has it; the parent itself comes from this revision's `parent_id`.
      const parent = row.parent_id === null ? undefined : rows(this.sql, this.around, `e.id = ?${live ? ' AND e.published_revision IS NOT NULL' : ''}`, row.parent_id)[0]
      record.ancestors = (parent ? others.chain(parent) ?? [] : []).map(crumb)
      record.children = rows(this.sql, this.around, `e.${live ? 'published_parent_id' : 'parent_id'} = ?${live ? ' AND e.published_revision IS NOT NULL' : ''} ORDER BY e.id LIMIT 48`, row.id).map(crumb)
    }
    return record
  }

  #sort(type: string, order: ListOrder) {
    if (order === 'title') return `json_extract(r.data, '$.${this.definition(type).titleField}') COLLATE NOCASE, e.id`
    return order === 'oldest' ? 'e.first_published_at ASC, e.id ASC' : 'e.first_published_at DESC, e.id DESC'
  }

  /** Records of entry rows, without the ones that have no URL in this mode. */
  #records(found: EntryRow[]) {
    return found.map(row => this.record(row)).filter(record => this.mode === 'preview' || record.url !== null)
  }

  /** At most `limit` entries of a type after `skip`, in one query, and whether more follow. */
  list(type: string, limit: number, order: ListOrder, skip = 0): { items: PublicRecord[]; next: boolean } {
    const published = this.mode === 'published' ? ' AND e.published_revision IS NOT NULL' : ''
    const found = rows(this.sql, this.mode, `e.type_id = ?${published} ORDER BY ${this.#sort(type, order)} LIMIT ? OFFSET ?`, type, limit + 1, skip)
    return { items: this.#records(found.slice(0, limit)), next: found.length > limit }
  }

  /** How many published entries a type has. */
  count(type: string): number {
    return keptIds(this.sql, type, 'SELECT id FROM cms_entries WHERE type_id = ? AND published_revision IS NOT NULL', type).length
  }

  /** The published entries that point to `target` through the archive `related.<type>.<field>`, in the list's order. */
  archive(source: string, target: number, order: ListOrder): number[] {
    const [, type, field] = source.split('.') as [string, string, string]
    const data = order === 'title' ? 'JOIN cms_entry_revisions r ON r.entry_id = e.id AND r.revision = e.published_revision' : ''
    return keptIds(this.sql, `${source} ${target} ${order}`,
      `SELECT e.id FROM cms_references f JOIN cms_entries e ON e.id = f.entry_id ${data}
       WHERE f.target_kind = 'entry' AND f.target_id = ? AND f.side = 'published' AND f.public = 1 AND f.field = ?
         AND e.type_id = ? AND e.published_revision IS NOT NULL ORDER BY ${this.#sort(type, order)}`, target, field, type)
  }

  /** The records of published entries, in the order of `ids`. */
  records(ids: number[]): PublicRecord[] {
    const found = new Map(rows(this.sql, 'published', 'e.id IN (SELECT value FROM json_each(?)) AND e.published_revision IS NOT NULL', JSON.stringify(ids)).map(row => [row.id, row]))
    return this.#records(ids.flatMap(id => found.get(id) ?? []))
  }
}

/**
 * The relation archives a detail layout shows for one entry. The first is paged; null when `page` is past its end, or
 * when a later page is asked of a layout without one.
 */
function related(sql: SqlStorage, data: PublicData, layout: Node, id: number, page: number, path: string): { related: Record<string, Record<string, PublicRecord[]>>; pager?: Pager } | null {
  const sources = relatedSources(layout)
  if (page > 1 && !sources.length) return null
  // An archive shows what visitors see, also in a preview.
  const live = new PublicData(sql, 'published')
  const found: Record<string, Record<string, PublicRecord[]>> = {}
  let pager: Pager | undefined
  for (const [index, source] of sources.entries()) {
    const { limit, order } = listSettings(layout, source)!
    const ids = data.archive(source, id, order)
    const at = index === 0 ? page : 1
    if (at > 1 && (at - 1) * limit >= ids.length) return null
    const [, type, field] = source.split('.') as [string, string, string]
    ;(found[type] ??= {})[field] = live.records(ids.slice((at - 1) * limit, at * limit))
    if (index === 0 && (at > 1 || at * limit < ids.length)) pager = { source, size: limit, page: at, next: at * limit < ids.length, path }
  }
  return { related: found, pager }
}

/**
 * An entry's draft on the page visitors would get once it is published: its type's published detail template, with
 * everything around it as it is live. Admins only (the route), never cached.
 */
export function previewEntry(sql: SqlStorage, id: number): RenderInput | { error: string } | null {
  const row = rows(sql, 'preview', 'e.id = ?', id)[0]
  if (!row) return null
  const data = new PublicData(sql, 'preview', 'published')
  const binding = data.bindings().find(b => b.type === row.type_id && b.view === 'detail')
  const template = binding && templateRow(sql, binding.template)
  if (!template || template.published_revision === null) return { error: 'Jenis konten ini belum punya halaman di situs.' }
  const layout = publishedLayout(sql, template)
  return { layout, view: 'detail', mode: 'preview', title: data.title(row), data: { entry: data.detail(row), related: related(sql, data, layout, row.id, 1, '')!.related, list: listOf(data, storedHome(sql), row.type_id) } }
}

/** The live address of a published entry; null when it is not live or its type has no page. */
export function entryAddress(sql: SqlStorage, id: number): { url: string | null } | null {
  if (!sql.exec('SELECT 1 FROM cms_entries WHERE id = ?', id).toArray().length) return null
  const row = rows(sql, 'published', 'e.id = ? AND e.published_revision IS NOT NULL', id)[0]
  return { url: row ? new PublicData(sql, 'published').url(row) : null }
}

const ITEMS = { limit: 12, order: 'newest' } as const

function match(pattern: string, segments: string[]): { slug?: string; path?: string } | null {
  const parts = pattern === '/' ? [] : pattern.slice(1).split('/')
  const captured: { slug?: string; path?: string } = {}
  for (const [index, part] of parts.entries()) {
    if (part === '*path') {
      const rest = segments.slice(index)
      if (!rest.length) return null
      captured.path = rest.join('/')
      return captured
    }
    if (index >= segments.length) return null
    if (part === ':slug') captured.slug = segments[index]
    else if (part !== segments[index]) return null
  }
  return parts.length === segments.length ? captured : null
}

const layoutOf = (sql: SqlStorage, template: TemplateRow, revision: number) => {
  const layout = JSON.parse(revisionRow(sql, template.id, revision)!.layout) as Node
  // The shipped article page, never changed, gets its back link to the list without a new revision.
  return template.id === 'artikel-detail' && revision === 1 ? listBackLink(layout) : layout
}
const publishedLayout = (sql: SqlStorage, template: TemplateRow) => layoutOf(sql, template, template.published_revision!)
const listOf = (data: PublicData, home: HomeChoice | null, type: string) => ({ url: listAddress(data.bindings(), home, type) ?? '/' })
/** Page `page` of a list; null past the last one. */
function listInput(data: PublicData, template: TemplateRow, layout: Node, title: string | null, path: string, page: number): RenderInput | null {
  const shown = listSettings(layout, 'items')
  const { limit, order } = shown ?? ITEMS
  if (page > 1 && (!shown || (page - 1) * limit >= data.count(template.type_id))) return null
  const { items, next } = data.list(template.type_id, limit, order, (page - 1) * limit)
  const pager = shown && (page > 1 || next) ? { source: 'items', size: limit, page, next, path } : undefined
  return { layout, view: 'list', mode: 'published', title, head: { path, page, list: template.type_id }, data: { items }, pager }
}
function detailInput(
  sql: SqlStorage, data: PublicData, layout: Node, row: EntryRow, home: HomeChoice | null, title: string | null, path: string, page: number,
): RenderInput | null {
  const archives = related(sql, data, layout, row.id, page, path)
  if (!archives) return null
  return { layout, view: 'detail', mode: 'published', title, head: { ...data.head(row, path), page }, data: { entry: data.detail(row), related: archives.related, list: listOf(data, home, row.type_id) }, pager: archives.pager }
}

/** The template that draws a type's list as the home page: the one a route uses, if any. */
const homeListTemplate = (sql: SqlStorage, type: string) => sql.exec<TemplateRow>(
  `SELECT * FROM cms_templates t WHERE type_id = ? AND view = 'list' AND published_revision IS NOT NULL
   ORDER BY NOT EXISTS (SELECT 1 FROM cms_bindings b WHERE b.template_id = t.id), id LIMIT 1`, type,
).toArray()[0]

/** Deletes a template that no route and no home page uses. Null when there is none. */
export function deleteTemplate(sql: SqlStorage, id: string): { deleted: true } | { error: string } | null {
  const template = templateRow(sql, id)
  if (!template) return null
  const used = listBindings(sql).filter(binding => binding.template === id).map(binding => binding.pattern)
  if (used.length) return { error: `Template ini masih dipasang di ${used.join(', ')}. Lepas alamatnya dulu.` }
  const home = storedHome(sql)
  if (home?.kind === 'list' && home.type === template.type_id && homeListTemplate(sql, home.type)?.id === id) {
    return { error: 'Template ini menggambar beranda. Pilih beranda lain dulu.' }
  }
  sql.exec('DELETE FROM cms_templates WHERE id = ?', id)
  return { deleted: true }
}

/**
 * The home page the owner chose: a type's list, on the template a route uses for it, or one published page on its
 * type's detail template. Undefined when it can no longer be shown, so that the route at `/` answers; null past the
 * last page of its list.
 */
function homeInput(sql: SqlStorage, data: PublicData, home: HomeChoice, page: number): RenderInput | null | undefined {
  if (home.kind === 'list') {
    const template = homeListTemplate(sql, home.type)
    return template ? listInput(data, template, publishedLayout(sql, template), null, '/', page) : undefined
  }
  const row = rows(sql, 'published', 'e.id = ? AND e.published_revision IS NOT NULL', home.id)[0]
  const binding = row && data.bindings().find(b => b.type === row.type_id && b.view === 'detail')
  const template = binding && templateRow(sql, binding.template)
  if (!template || template.published_revision === null) return undefined
  return detailInput(sql, data, publishedLayout(sql, template), row!, home, null, '/', page)
}

/**
 * The public fallback (SPEC §5): the chosen home page at `/`, then exact paths, then `:slug`, then `*path`. Only
 * published templates and published entries; a request no binding answers returns null and goes on to the 404 page.
 */
export function resolvePath(sql: SqlStorage, path: string, home: HomeChoice | null = null, page = 1): RenderInput | null {
  const clean = path.replace(/\/+$/, '') || '/'
  const segments = clean === '/' ? [] : clean.slice(1).split('/')
  if (segments.some(segment => !/^[a-z0-9-]+$/.test(segment))) return null
  const data = new PublicData(sql, 'published')
  if (clean === '/' && home) {
    const shown = homeInput(sql, data, home, page)
    if (shown !== undefined) return shown
  }
  for (const binding of data.bindings()) {
    const captured = match(binding.pattern, segments)
    if (!captured) continue
    const template = templateRow(sql, binding.template)!
    if (template.published_revision === null) continue
    const layout = publishedLayout(sql, template)
    if (template.view === 'list') return listInput(data, template, layout, clean === '/' ? null : data.definition(template.type_id).label, clean, page)
    const row = findRow(sql, data, template.type_id, captured.path ?? captured.slug!)
    if (row) return detailInput(sql, data, layout, row, home, data.title(row), clean, page)
  }
  return null
}

/** The published entry of a type whose page path ends in `slugs`: its slug, or the chain of a nested one. */
export const publishedUnder = (sql: SqlStorage, type: string, slugs: string) => findRow(sql, new PublicData(sql, 'published'), type, slugs)

/** A published entry by slug chain, walking published parents from the root. */
function findRow(sql: SqlStorage, data: PublicData, type: string, path: string): EntryRow | null {
  let found: EntryRow | undefined
  const segments = path.split('/')
  if (segments.length > 1 && !data.definition(type).hierarchical) return null
  for (const segment of segments) {
    found = rows(sql, 'published', 'e.type_id = ? AND e.published_revision IS NOT NULL AND e.published_slug = ? AND e.published_parent_id IS ?', type, segment, found?.id ?? null)[0]
    if (!found) return null
  }
  return found ?? null
}

/**
 * An admin preview of a template's draft (or a given revision) with draft entry values. Never reachable from the public
 * fallback: the route sits under /api/admin and answers with no-store.
 */
export function previewTemplate(sql: SqlStorage, id: string, options: { entry?: number; revision?: number }): RenderInput | { error: string } | null {
  const template = templateRow(sql, id)
  if (!template) return null
  const revision = revisionRow(sql, id, options.revision ?? template.revision)
  if (!revision) return { error: 'Revisi template tidak ditemukan.' }
  const layout = layoutOf(sql, template, revision.revision)
  const data = new PublicData(sql, 'preview')
  if (template.view === 'list') return { layout, view: 'list', mode: 'preview', title: data.definition(template.type_id).label, data: { items: data.list(template.type_id, (listSettings(layout, 'items') ?? ITEMS).limit, (listSettings(layout, 'items') ?? ITEMS).order).items } }
  const row = options.entry !== undefined
    ? rows(sql, 'preview', 'e.id = ? AND e.type_id = ?', options.entry, template.type_id)[0]
    : rows(sql, 'preview', 'e.type_id = ? ORDER BY e.updated_at DESC LIMIT 1', template.type_id)[0]
  if (!row) return { error: 'Belum ada entri untuk pratinjau.' }
  return { layout, view: 'detail', mode: 'preview', title: data.title(row), data: { entry: data.detail(row), related: related(sql, data, layout, row.id, 1, '')!.related, list: listOf(data, storedHome(sql), template.type_id) } }
}
