// Migration drafts, their dry run, and activation (docs/cms/SPEC.md §1 "Schema migrations"). The dry run writes nothing;
// activation repeats it in the same synchronous write and refuses when the state it saw has changed.
import { activeDefinition } from '@/features/cms/content-types/server'
import { allFields, fieldAt, fieldPath, parentPath, pathLabel, setAt, valueAt, type Definition, isRelation } from '@/features/cms/content-types/contract'
import { parseEntryData, type EntryData } from '@/features/cms/entries/contract'
import { indexEntry, indexType, sameReferences } from '@/features/cms/entries/references'
import { insertRevision, referenceErrors, type Routing } from '@/features/cms/entries/server'
import { activeDefinitions } from '@/features/cms/content-types/server'
import { checkLayout, type Node, type View } from '@/features/cms/templates/contract'
import {
  MIGRATION_LIMITS, parseMigrationDocument, planMigration, renameBindings, transform,
  type Migration, type MigrationDocument, type MigrationDryRun, type MigrationError, type MigrationFailure, type MigrationSummary,
  type RevisionPlan, type ValueChange,
} from './contract'

type MigrationRow = {
  id: number; type_id: string; revision: number; base_schema_version: number; activated_schema_version: number | null
  activated_at: string | null; created_at: string; updated_at: string
}

const migrationRow = (sql: SqlStorage, id: number) => sql.exec<MigrationRow>('SELECT * FROM cms_migrations WHERE id = ?', id).toArray()[0]
const documentOf = (sql: SqlStorage, id: number, revision: number) =>
  sql.exec<{ document: string }>('SELECT document FROM cms_migration_revisions WHERE migration_id = ? AND revision = ?', id, revision).toArray()[0]?.document

function toSummary(row: MigrationRow): MigrationSummary {
  return {
    id: row.id, type: row.type_id, status: row.activated_at ? 'activated' : 'draft', revision: row.revision,
    baseSchemaVersion: row.base_schema_version, activatedSchemaVersion: row.activated_schema_version, updatedAt: row.updated_at,
  }
}

export function listMigrations(sql: SqlStorage): MigrationSummary[] {
  return sql.exec<MigrationRow>('SELECT * FROM cms_migrations ORDER BY updated_at DESC, id DESC').toArray().map(toSummary)
}

export function getMigration(sql: SqlStorage, id: number): Migration | null {
  const row = migrationRow(sql, id)
  if (!row) return null
  const history = sql.exec<{ revision: number; created_at: string; username: string | null }>(
    `SELECT r.revision, r.created_at, u.username FROM cms_migration_revisions r LEFT JOIN users u ON u.id = r.created_by
     WHERE r.migration_id = ? ORDER BY r.revision DESC`, id,
  ).toArray().map(r => ({ revision: r.revision, createdAt: r.created_at, createdBy: r.username }))
  return { ...toSummary(row), document: JSON.parse(documentOf(sql, id, row.revision)!), activatedAt: row.activated_at, history }
}

export type MigrationWrite = { migration: Migration } | { errors: MigrationError[] } | { conflict: Migration } | { error: string }

/** Checks a draft's shape and that its type exists. The operations are checked by the dry run, so a draft can be saved half-done. */
function checkDraft(sql: SqlStorage, value: unknown): { document: MigrationDocument } | { errors: MigrationError[] } {
  const parsed = parseMigrationDocument(value)
  if ('errors' in parsed) return parsed
  if (!activeDefinition(sql, parsed.document.type)) return { errors: [{ path: 'type', message: `Tipe “${parsed.document.type}” tidak ada.` }] }
  return parsed
}

export function createMigration(sql: SqlStorage, value: unknown, userId: number): MigrationWrite {
  const checked = checkDraft(sql, value)
  if ('errors' in checked) return checked
  const { document } = checked
  const now = new Date().toISOString()
  const { id } = sql.exec<{ id: number }>(
    'INSERT INTO cms_migrations (type_id, revision, base_schema_version, created_at, updated_at) VALUES (?, 1, ?, ?, ?) RETURNING id',
    document.type, document.baseSchemaVersion, now, now,
  ).one()
  sql.exec('INSERT INTO cms_migration_revisions (migration_id, revision, document, created_by, created_at) VALUES (?, 1, ?, ?, ?)', id, JSON.stringify(document), userId, now)
  return { migration: getMigration(sql, id)! }
}

/** A new draft revision, if the migration is still at `expected` and not activated. Its type cannot change. */
export function saveMigrationDraft(sql: SqlStorage, id: number, value: unknown, expected: number, userId: number): MigrationWrite | null {
  const row = migrationRow(sql, id)
  if (!row) return null
  if (row.activated_at) return { error: 'Migrasi ini sudah diaktifkan. Buat migrasi baru untuk perubahan berikutnya.' }
  if (row.revision !== expected) return { conflict: getMigration(sql, id)! }
  const checked = checkDraft(sql, value)
  if ('errors' in checked) return checked
  if (checked.document.type !== row.type_id) return { errors: [{ path: 'type', message: 'type tidak bisa diubah. Buat migrasi baru untuk tipe lain.' }] }
  const now = new Date().toISOString()
  sql.exec('INSERT INTO cms_migration_revisions (migration_id, revision, document, created_by, created_at) VALUES (?, ?, ?, ?, ?)', id, row.revision + 1, JSON.stringify(checked.document), userId, now)
  sql.exec('UPDATE cms_migrations SET revision = ?, base_schema_version = ?, updated_at = ? WHERE id = ?', row.revision + 1, checked.document.baseSchemaVersion, now, id)
  return { migration: getMigration(sql, id)! }
}

/** Deletes a draft that was never activated: an activated one is the history of the type. Null when there is none. */
export function deleteMigration(sql: SqlStorage, id: number): { deleted: true } | { error: string } | null {
  const row = migrationRow(sql, id)
  if (!row) return null
  if (row.activated_at) return { error: 'Migrasi yang sudah diaktifkan adalah riwayat, jadi tidak bisa dihapus.' }
  sql.exec('DELETE FROM cms_migrations WHERE id = ?', id)
  return { deleted: true }
}

// ---- Dry run ------------------------------------------------------------------------------------------------------

type EntryState = {
  id: number; revision: number; published_revision: number | null
  draft: string; draft_slug: string; draft_parent: number | null
  published: string | null; published_slug: string | null; published_parent: number | null
  draft_seo: string | null; published_seo: string | null
}
type TemplateState = { id: string; type_id: string; view: View; revision: number; published_revision: number | null; draft: string; published: string | null }

/** One revision to write at activation. */
type RevisionWrite = Routing
const seoOf = (stored: string | null): Routing['seo'] => stored ? JSON.parse(stored) as Routing['seo'] : null
/** An affected entry: the revision(s) to add on top. `published` null keeps an unpublished entry unpublished. */
type EntryWrite = { id: number; revision: number; published: RevisionWrite | null; draft: RevisionWrite; shared: boolean }
type TemplateWrite = { id: string; revision: number; published: Node | null; draft: Node; shared: boolean }
export type Prepared = { dryRun: MigrationDryRun; definition: Definition | null; entries: EntryWrite[]; templates: TemplateWrite[]; unasked?: boolean }

/** FNV-1a: a short fingerprint of the rows a dry run saw. A concurrency check, not a security boundary. */
export function fingerprint(text: string): string {
  let hash = 0xcbf29ce484222325n
  for (let i = 0; i < text.length; i++) hash = BigInt.asUintN(64, (hash ^ BigInt(text.charCodeAt(i))) * 0x100000001b3n)
  return hash.toString(36)
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
/** Equal whatever the order of keys: a change of the order of fields rewrites nothing. */
const canonical = (value: unknown) => JSON.stringify(value, (_, inner) => isRecord(inner) ? Object.fromEntries(Object.entries(inner).sort()) : inner)

/** The values of an entry by path: rows and groups taken apart, a gallery kept whole. */
function flat(data: Record<string, unknown>, prefix = '', into = new Map<string, unknown>()): Map<string, unknown> {
  for (const [key, value] of Object.entries(data)) {
    if (isRecord(value)) flat(value, `${prefix}${key}.`, into)
    else if (Array.isArray(value) && value.some(isRecord)) value.forEach((row, index) => { if (isRecord(row)) flat(row, `${prefix}${key}.${index}.`, into) })
    else into.set(prefix + key, value)
  }
  return into
}

/** Where an answer for this error goes: a picture of a gallery is answered with the whole gallery. */
export const questionPath = (definition: Definition, path: string) =>
  fieldAt(definition, fieldPath(path))?.type === 'gallery' ? path.replace(/\.\d+$/, '') : path

/**
 * Builds the dry run and, when it has no failures, the writes activation would make. `value` is the migration document,
 * `source` the draft it came from. `old` replaces the stored definition for the plan only: the type form uses it for a
 * field that changes kind while no entry holds a value, where there is nothing to convert. With `answersOnly`, also for
 * the type form, `values` may fill only what the change could not carry; `unasked` says that they tried more.
 */
export function prepare(sql: SqlStorage, source: { id: number; revision: number }, value: unknown, old?: Definition, answersOnly = false): Prepared {
  let unasked = false
  const failures: MigrationFailure[] = []
  const base = (token: string, extra: Partial<MigrationDryRun> = {}): MigrationDryRun => ({
    migration: source.id, revision: source.revision, baseVersion: 0, token, changes: [], entries: [], templates: [], failures, limit: MIGRATION_LIMITS.entries, ...extra,
  })
  const parsed = parseMigrationDocument(value)
  if ('errors' in parsed) {
    failures.push(...parsed.errors.map(error => ({ entry: null, message: `${error.path}: ${error.message}` })))
    return { dryRun: base(''), definition: null, entries: [], templates: [] }
  }
  const { document } = parsed
  const active = activeDefinition(sql, document.type)
  if (!active) {
    failures.push({ entry: null, message: `Tipe “${document.type}” tidak ada.` })
    return { dryRun: base(''), definition: null, entries: [], templates: [] }
  }
  const before = old ?? active.definition
  const after = document.definition

  const entryRows = sql.exec<EntryState>(
    `SELECT e.id, e.revision, e.published_revision, d.data AS draft, d.slug AS draft_slug, d.parent_id AS draft_parent,
       p.data AS published, p.slug AS published_slug, p.parent_id AS published_parent, d.seo AS draft_seo, p.seo AS published_seo
     FROM cms_entries e JOIN cms_entry_revisions d ON d.entry_id = e.id AND d.revision = e.revision
     LEFT JOIN cms_entry_revisions p ON p.entry_id = e.id AND p.revision = e.published_revision
     WHERE e.type_id = ? ORDER BY e.id`, document.type,
  ).toArray()
  const templateRows = sql.exec<TemplateState>(
    `SELECT t.id, t.type_id, t.view, t.revision, t.published_revision, d.layout AS draft, p.layout AS published FROM cms_templates t
     JOIN cms_template_revisions d ON d.template_id = t.id AND d.revision = t.revision
     LEFT JOIN cms_template_revisions p ON p.template_id = t.id AND p.revision = t.published_revision
     WHERE t.type_id = ?1 OR d.layout LIKE '%"related.' || ?1 || '.%' OR p.layout LIKE '%"related.' || ?1 || '.%'
     ORDER BY t.id`, document.type,
  ).toArray()
  const token = fingerprint([
    active.schemaVersion, source.id, source.revision,
    ...entryRows.map(e => `e${e.id}:${e.revision}:${e.published_revision}`),
    ...templateRows.map(t => `t${t.id}:${t.revision}:${t.published_revision}`),
  ].join('|'))

  if (document.baseSchemaVersion !== active.schemaVersion) {
    failures.push({ entry: null, message: `Migrasi dibuat untuk skema v${document.baseSchemaVersion}, padahal skema ${document.type} sekarang v${active.schemaVersion}. Perbarui definisi dan baseSchemaVersion.` })
  }
  for (const { field, path } of allFields(after.fields)) {
    if (isRelation(field) && field.target !== after.id && !activeDefinition(sql, field.target)) {
      failures.push({ entry: null, field: field.name, message: `definition.${path}.target: tipe “${field.target}” tidak ada.` })
    }
  }
  const planned = planMigration(before, after, document.operations)
  if ('errors' in planned) {
    failures.push(...planned.errors.map(error => ({ entry: null, message: `${error.path}: ${error.message}` })))
    return { dryRun: base(token, { baseVersion: active.schemaVersion }), definition: after, entries: [], templates: [] }
  }
  const { plan } = planned
  if (before.hierarchical && !after.hierarchical) {
    const nested = entryRows.filter(e => e.draft_parent !== null || e.published_parent !== null).map(e => e.id)
    if (nested.length) failures.push({ entry: null, message: `Entri #${nested.join(', #')} masih punya induk, jadi hierarchical tidak bisa dimatikan.` })
  }
  const known = new Set(entryRows.map(e => e.id))
  for (const id of Object.keys(document.values)) {
    if (!known.has(Number(id))) failures.push({ entry: Number(id), message: `Entri #${id} bukan ${before.label}, jadi nilainya tidak dipakai.` })
  }

  // Entries: each revision through the operations, then the supplied values, then the new definition's rules.
  // What was stored, under the new names: what a change is compared with.
  const renaming = { operations: plan.operations.filter(operation => operation.op === 'rename'), renames: plan.renames }
  const entries: MigrationDryRun['entries'] = []
  const entryWrites: EntryWrite[] = []
  for (const entry of entryRows) {
    const supplied = document.values[String(entry.id)] ?? {}
    const run = (json: string, which: 'draft' | 'published') => {
      const data = JSON.parse(json) as EntryData
      const { data: next, failures: lost } = transform(data, plan, after)
      const given = Object.keys({ ...supplied.both, ...supplied[which] })
      if (answersOnly && given.length) {
        // Anything else would change data the summary never named.
        const carried = parseEntryData(after, structuredClone(next))
        const errors = 'errors' in carried ? carried.errors : referenceErrors(sql, after, carried.data)
        const open = new Set([...lost.map(failure => failure.field), ...Object.keys(errors)].map(path => questionPath(after, path)))
        unasked ||= given.some(field => !open.has(field))
      }
      for (const [path, value] of Object.entries({ ...supplied.both, ...supplied[which] })) {
        if (!setAt(next, path, value)) failures.push({ entry: entry.id, which, field: path, value, message: `values: “${path}” menunjuk baris atau kelompok yang tidak ada.` })
      }
      const missing = (path: string) => lost.some(failure => failure.field === path) && valueAt(next, path) === undefined
      for (const failure of lost) if (missing(failure.field)) failures.push({ entry: entry.id, which, field: failure.field, value: failure.value, message: `${failure.message} Isi nilainya di values.` })
      const checked = parseEntryData(after, next)
      const errors = 'errors' in checked ? checked.errors : referenceErrors(sql, after, checked.data)
      for (const [field, message] of Object.entries(errors)) {
        if (!missing(field)) failures.push({ entry: entry.id, which, field, value: valueAt(next, field), message })
      }
      const result = ('data' in checked ? checked.data : next) as EntryData
      const was = flat(transform(data, renaming, after).data)
      const now = flat(result)
      const changes: ValueChange[] = []
      for (const field of new Set([...was.keys(), ...now.keys()])) {
        if (!same(was.get(field), now.get(field))) changes.push({ field, before: was.get(field) ?? null, after: now.get(field) ?? null })
      }
      return { data: result, changes, changed: changes.length > 0 || canonical(data) !== canonical(result) }
    }
    const draft = run(entry.draft, 'draft')
    const shared = entry.published_revision === entry.revision
    const published = entry.published === null ? null : shared && !supplied.draft && !supplied.published ? draft : run(entry.published, 'published')
    if (!draft.changed && !published?.changed) continue
    const both = shared && published !== null && same(published.data, draft.data)
    const revisions: RevisionPlan[] = both ? [{ which: 'both', changes: draft.changes }]
      : [...(published ? [{ which: 'published' as const, changes: published.changes }] : []), { which: 'draft' as const, changes: draft.changes }]
    const title = JSON.parse(entry.draft)[before.titleField]
    entries.push({ id: entry.id, title: typeof title === 'string' ? title : entry.draft_slug, revisions })
    entryWrites.push({
      id: entry.id, revision: entry.revision, shared: both,
      draft: { slug: entry.draft_slug, parent: entry.draft_parent, data: draft.data, seo: seoOf(entry.draft_seo) },
      published: published && entry.published_slug !== null ? { slug: entry.published_slug, parent: entry.published_parent, data: published.data, seo: seoOf(entry.published_seo) } : null,
    })
  }
  if (entries.length > MIGRATION_LIMITS.entries) {
    failures.push({ entry: null, message: `Migrasi ini mengubah ${entries.length} entri, padahal batasnya ${MIGRATION_LIMITS.entries} per migrasi. Pecah menjadi beberapa migrasi.` })
  }
  const rewritten = new Set(entries.map(entry => entry.id))
  const text = entryRows.reduce((sum, e) => sum + (rewritten.has(e.id) ? e.draft.length + (e.published_revision === e.revision ? 0 : e.published?.length ?? 0) : 0), 0)
  if (text > MIGRATION_LIMITS.textLength) {
    failures.push({ entry: null, message: `Isi entri yang diubah migrasi ini ${Math.ceil(text / 1_000_000)} juta karakter, terlalu besar untuk satu migrasi (paling banyak ${MIGRATION_LIMITS.textLength / 1_000_000} juta).` })
  }

  // Templates: renamed bindings, or the layouts the document supplies, checked against the new definition.
  const own = new Set(templateRows.map(t => t.id))
  for (const id of Object.keys(document.templates)) {
    if (!own.has(id)) failures.push({ entry: null, template: id, message: `Template “${id}” bukan template ${before.label}.` })
  }
  const templates: MigrationDryRun['templates'] = []
  const templateWrites: TemplateWrite[] = []
  const definitions = [...activeDefinitions(sql).filter(definition => definition.id !== after.id), after]
  for (const template of templateRows) {
    const given = document.templates[template.id]
    const scope = { type: document.type, own: template.type_id === document.type }
    const draft = given ?? renameBindings(JSON.parse(template.draft) as Node, plan.renames, scope)
    const published = template.published === null ? null : given ?? renameBindings(JSON.parse(template.published) as Node, plan.renames, scope)
    for (const [which, layout] of [['draft', draft], ['published', published]] as const) {
      if (!layout) continue
      const errors = checkLayout(layout, definitions.find(definition => definition.id === template.type_id)!, template.view, definitions)
      if (errors.length) failures.push({ entry: null, template: template.id, message: `Template “${template.id}” (${which === 'draft' ? 'draf' : 'terbit'}) tidak cocok dengan definisi baru: ${errors[0]!.path}: ${errors[0]!.message} Sertakan layout baru di templates.` })
    }
    const changed = !same(draft, JSON.parse(template.draft)) || (published !== null && !same(published, JSON.parse(template.published!)))
    // Another type's template is listed when the migration changes it.
    if (scope.own || changed || given) templates.push({ id: template.id, source: given ? 'document' : changed ? 'renamed' : 'unchanged' })
    if (changed) {
      templateWrites.push({ id: template.id, revision: template.revision, draft, published, shared: template.published_revision === template.revision && same(draft, published) })
    }
  }

  const changes = diffFields(before, after, plan.renames)
  return { dryRun: base(token, { baseVersion: active.schemaVersion, changes, entries, templates }), definition: after, entries: entryWrites, templates: templateWrites, ...(unasked ? { unasked } : {}) }
}

function diffFields(before: Definition, after: Definition, renames: Record<string, string>): MigrationDryRun['changes'] {
  const changes: MigrationDryRun['changes'] = []
  const next = new Map([...allFields(after.fields)].map(found => [found.name, found.field]))
  const kept = new Set<string>()
  for (const { field, name: was } of allFields(before.fields)) {
    const name = renames[was] ?? was
    const now = next.get(name)
    if (!now) {
      // Inside a removed group or list, its own line says it.
      const parent = parentPath(was)
      if (!parent || next.has(renames[parent] ?? parent)) changes.push({ kind: 'remove', field: was, message: `Field “${pathLabel(before, was)}” dihapus.` })
      continue
    }
    kept.add(name)
    if (name !== was) changes.push({ kind: 'change', field: name, message: `Field “${was}” menjadi “${name}”.` })
    if (now.type !== field.type) changes.push({ kind: 'change', field: name, message: `Jenis field “${now.label}” berubah dari ${field.type} ke ${now.type}.` })
    if (!!now.required !== !!field.required) changes.push({ kind: 'change', field: name, message: `Field “${now.label}” ${now.required ? 'menjadi wajib' : 'tidak lagi wajib'}.` })
  }
  for (const { name } of allFields(after.fields)) {
    const parent = parentPath(name)
    if (!kept.has(name) && (!parent || kept.has(parent))) changes.push({ kind: 'add', field: name, message: `Field baru “${pathLabel(after, name)}”.` })
  }
  return changes
}

/** The dry run of a migration draft's latest revision. Writes nothing. */
export function dryRunMigration(sql: SqlStorage, id: number): MigrationDryRun | { error: string } | null {
  const row = migrationRow(sql, id)
  if (!row) return null
  if (row.activated_at) return { error: 'Migrasi ini sudah diaktifkan.' }
  return prepare(sql, row, JSON.parse(documentOf(sql, id, row.revision)!)).dryRun
}

// ---- Activation ---------------------------------------------------------------------------------------------------

export type ActivateMigration =
  | { migration: Migration; schemaVersion: number }
  | { conflict: { message: string; dryRun: MigrationDryRun | null } }
  | { failed: MigrationDryRun }
  | { error: string }

/**
 * Activates the migration at `revision` if the type is still at `expectedSchemaVersion` and nothing changed since the
 * dry run that returned `token`. The dry run runs again here; its writes happen in this call (one transaction).
 */
export function activateMigration(sql: SqlStorage, id: number, revision: number, expectedSchemaVersion: number, token: string, userId: number): ActivateMigration | null {
  const row = migrationRow(sql, id)
  if (!row) return null
  if (row.activated_at) return { error: 'Migrasi ini sudah diaktifkan.' }
  if (row.revision !== revision) return { conflict: { message: `Draf migrasi sudah berubah (sekarang revisi ${row.revision}). Jalankan uji coba lagi.`, dryRun: null } }
  const active = activeDefinition(sql, row.type_id)!
  if (active.schemaVersion !== expectedSchemaVersion) return { conflict: { message: `Skema ${row.type_id} sudah berubah ke v${active.schemaVersion}. Perbarui migrasi dan uji coba lagi.`, dryRun: null } }
  const prepared = prepare(sql, row, JSON.parse(documentOf(sql, id, revision)!))
  if (prepared.dryRun.token !== token) return { conflict: { message: 'Entri atau template berubah sejak uji coba. Jalankan uji coba lagi.', dryRun: prepared.dryRun } }
  if (prepared.dryRun.failures.length || !prepared.definition) return { failed: prepared.dryRun }

  const now = new Date().toISOString()
  const version = apply(sql, row.type_id, active, prepared, userId, now)
  sql.exec('UPDATE cms_migrations SET activated_schema_version = ?, activated_at = ?, updated_at = ? WHERE id = ?', version, now, now, id)
  return { migration: getMigration(sql, id)!, schemaVersion: version }
}

/**
 * The writes of a dry run without failures. A change made in the type form goes through here too, and is recorded like
 * any migration when it has operations or rewrites entries.
 */
export function activatePrepared(sql: SqlStorage, document: MigrationDocument, prepared: Prepared, userId: number): number {
  const now = new Date().toISOString()
  const version = apply(sql, document.type, activeDefinition(sql, document.type)!, prepared, userId, now)
  if (document.operations.length || prepared.entries.length) {
    const { id } = sql.exec<{ id: number }>(
      `INSERT INTO cms_migrations (type_id, revision, base_schema_version, activated_schema_version, activated_at, created_at, updated_at)
       VALUES (?, 1, ?, ?, ?, ?, ?) RETURNING id`,
      document.type, document.baseSchemaVersion, version, now, now, now,
    ).one()
    sql.exec('INSERT INTO cms_migration_revisions (migration_id, revision, document, created_by, created_at) VALUES (?, 1, ?, ?, ?)', id, JSON.stringify(document), userId, now)
  }
  return version
}

/** Writes the new schema version, entry revisions, and template revisions. Returns the version. */
function apply(sql: SqlStorage, type: string, active: { definition: Definition; schemaVersion: number }, prepared: Prepared, userId: number, now: string): number {
  const version = active.schemaVersion + 1
  sql.exec('UPDATE cms_types SET schema_version = ?, updated_at = ? WHERE id = ?', version, now, type)
  sql.exec('INSERT INTO cms_schema_revisions (type_id, version, definition, created_by, created_at) VALUES (?, ?, ?, ?, ?)', type, version, JSON.stringify(prepared.definition), userId, now)

  for (const entry of prepared.entries) {
    let next = entry.revision
    let published: number | null = null
    if (entry.published) {
      insertRevision(sql, entry.id, ++next, version, entry.published, 'migrate', userId, now)
      published = next
    }
    if (!entry.shared) insertRevision(sql, entry.id, ++next, version, entry.draft, 'migrate', userId, now)
    sql.exec('UPDATE cms_entries SET revision = ?, published_revision = COALESCE(?, published_revision), updated_at = ? WHERE id = ?', next, published, now, entry.id)
  }
  // A field that changed name, type, or public flag changes the rows of entries the migration did not rewrite too.
  if (!sameReferences(active.definition, prepared.definition!)) indexType(sql, type)
  else for (const entry of prepared.entries) indexEntry(sql, entry.id)

  for (const template of prepared.templates) {
    let next = template.revision
    let published: number | null = null
    const add = (layout: Node) => {
      sql.exec('INSERT INTO cms_template_revisions (template_id, revision, layout, action, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', template.id, ++next, JSON.stringify(layout), 'migrate', userId, now)
    }
    if (template.published) { add(template.published); published = next }
    if (!template.shared) add(template.draft)
    sql.exec('UPDATE cms_templates SET revision = ?, published_revision = COALESCE(?, published_revision), updated_at = ? WHERE id = ?', next, published, now, template.id)
  }

  return version
}
