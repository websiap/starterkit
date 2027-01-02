// Content types and their schema revisions (docs/cms/SPEC.md §1 "Import and activation"). The active definition is the
// revision whose version equals cms_types.schema_version. Activation re-runs the dry run in the same synchronous write.
import {
  FIELD_TYPE_LABEL, allFields, isRelation, type ContentType, type ContentTypeSummary, type Definition, type DefinitionChange,
  type DefinitionError, type DryRun, type Field, parseDefinition,
} from './contract'
import { indexType, sameReferences } from '@/features/cms/entries/references'
import { entryConflicts } from '@/features/cms/entries/server'
import { templateConflicts } from '@/features/cms/templates/server'

type TypeRow = { id: string; schema_version: number; definition: string; updated_at: string }

function activeRow(sql: SqlStorage, id: string): TypeRow | undefined {
  return sql.exec<TypeRow>(
    `SELECT t.id, t.schema_version, r.definition, t.updated_at FROM cms_types t
     JOIN cms_schema_revisions r ON r.type_id = t.id AND r.version = t.schema_version WHERE t.id = ?`, id,
  ).toArray()[0]
}

/** The active definition of a type and its schema version. */
export function activeDefinition(sql: SqlStorage, id: string): { definition: Definition; schemaVersion: number } | null {
  const row = activeRow(sql, id)
  return row ? { definition: JSON.parse(row.definition) as Definition, schemaVersion: row.schema_version } : null
}

/** Every type's active definition, for what one type shows of another (relation archives). */
export const activeDefinitions = (sql: SqlStorage): Definition[] => sql.exec<{ definition: string }>(
  'SELECT r.definition FROM cms_types t JOIN cms_schema_revisions r ON r.type_id = t.id AND r.version = t.schema_version',
).toArray().map(row => JSON.parse(row.definition) as Definition)

export function listContentTypes(sql: SqlStorage): ContentTypeSummary[] {
  return sql.exec<TypeRow>(
    `SELECT t.id, t.schema_version, r.definition, t.updated_at FROM cms_types t
     JOIN cms_schema_revisions r ON r.type_id = t.id AND r.version = t.schema_version`,
  ).toArray().map((row) => {
    const definition = JSON.parse(row.definition) as Definition
    return {
      id: row.id, label: definition.label, schemaVersion: row.schema_version, hierarchical: definition.hierarchical === true,
      fieldCount: definition.fields.length, updatedAt: row.updated_at,
    }
  }).sort((a, b) => a.label.localeCompare(b.label, 'id') || a.id.localeCompare(b.id))
}

export function getContentType(sql: SqlStorage, id: string): ContentType | null {
  const row = activeRow(sql, id)
  if (!row) return null
  const history = sql.exec<{ version: number; created_at: string; username: string | null }>(
    `SELECT r.version, r.created_at, u.username FROM cms_schema_revisions r LEFT JOIN users u ON u.id = r.created_by
     WHERE r.type_id = ? ORDER BY r.version DESC`, id,
  ).toArray().map(r => ({ version: r.version, createdAt: r.created_at, createdBy: r.username }))
  return { id: row.id, schemaVersion: row.schema_version, definition: JSON.parse(row.definition) as Definition, history }
}

/** Reports what activating a definition would change, without writing. Errors are problems in the file itself. */
export function dryRunContentType(sql: SqlStorage, value: unknown): { definition: Definition; dryRun: DryRun } | { errors: DefinitionError[] } {
  const parsed = parseDefinition(value)
  if ('errors' in parsed) return parsed
  const { definition } = parsed
  const errors: DefinitionError[] = []
  for (const { field, path } of allFields(definition.fields)) {
    if (!isRelation(field) || field.target === definition.id) continue
    if (!sql.exec('SELECT 1 FROM cms_types WHERE id = ?', field.target).toArray().length) {
      errors.push({ path: `${path}.target`, message: `Tipe “${field.target}” tidak ada.` })
    }
  }
  if (errors.length) return { errors }

  const current = activeRow(sql, definition.id)
  if (!current) {
    return {
      definition,
      dryRun: {
        isNew: true, baseVersion: 0, conflicts: [],
        changes: definition.fields.map(field => ({ kind: 'add', field: field.name, message: `Field baru “${field.label}” (${FIELD_TYPE_LABEL[field.type]}).` })),
      },
    }
  }
  const before = JSON.parse(current.definition) as Definition
  const conflicts = [...entryConflicts(sql, before, definition), ...templateConflicts(sql, definition)]
  return { definition, dryRun: { isNew: false, baseVersion: current.schema_version, changes: diff(before, definition), conflicts } }
}

export type ActivateResult =
  | { type: ContentType; changed: boolean }
  | { errors: DefinitionError[] }
  | { rejected: DryRun }
  | { conflict: { schemaVersion: number } }

/**
 * Activates `definition` if the type is still at `expectedSchemaVersion` (0 for a new type) and the dry run, repeated
 * here, finds no conflict. A definition identical to the active one adds no revision.
 */
export function activateContentType(sql: SqlStorage, value: unknown, expectedSchemaVersion: number, userId: number): ActivateResult {
  const result = dryRunContentType(sql, value)
  if ('errors' in result) return result
  const { definition, dryRun } = result
  const current = activeRow(sql, definition.id)
  const version = current?.schema_version ?? 0
  if (version !== expectedSchemaVersion) return { conflict: { schemaVersion: version } }
  if (dryRun.conflicts.length) return { rejected: dryRun }

  const json = JSON.stringify(definition)
  if (current?.definition === json) return { type: getContentType(sql, definition.id)!, changed: false }
  const next = version + 1
  const now = new Date().toISOString()
  if (current) sql.exec('UPDATE cms_types SET schema_version = ?, updated_at = ? WHERE id = ?', next, now, definition.id)
  else sql.exec('INSERT INTO cms_types (id, schema_version, created_at, updated_at) VALUES (?, ?, ?, ?)', definition.id, next, now, now)
  sql.exec('INSERT INTO cms_schema_revisions (type_id, version, definition, created_by, created_at) VALUES (?, ?, ?, ?, ?)', definition.id, next, json, userId, now)
  if (current && !sameReferences(JSON.parse(current.definition) as Definition, definition)) indexType(sql, definition.id)
  return { type: getContentType(sql, definition.id)!, changed: true }
}

const RULE_KEYS = ['maxLength', 'min', 'max', 'default', 'options', 'target', 'onDelete', 'format', 'help', 'showIf', 'singular', 'fields'] as const

function diff(before: Definition, after: Definition): DefinitionChange[] {
  const changes: DefinitionChange[] = []
  if (before.label !== after.label) changes.push({ kind: 'change', message: `Label tipe “${before.label}” menjadi “${after.label}”.` })
  if (before.singular !== after.singular) changes.push({ kind: 'change', message: 'Sebutan satu entri berubah.' })
  if (before.titleField !== after.titleField) changes.push({ kind: 'change', message: `Field judul “${before.titleField}” menjadi “${after.titleField}”.` })
  if ((before.hierarchical === true) !== (after.hierarchical === true)) {
    changes.push({ kind: 'change', message: after.hierarchical ? 'Entri bisa punya induk (hierarchical).' : 'Entri tidak lagi punya induk (hierarchical dimatikan).' })
  }

  const old = new Map(before.fields.map(field => [field.name, field]))
  const next = new Map(after.fields.map(field => [field.name, field]))
  for (const field of before.fields) {
    if (!next.has(field.name)) changes.push({ kind: 'remove', field: field.name, message: `Field “${field.label}” dihapus.` })
  }
  for (const field of after.fields) {
    const was = old.get(field.name)
    if (!was) {
      changes.push({ kind: 'add', field: field.name, message: `Field baru “${field.label}” (${FIELD_TYPE_LABEL[field.type]}${field.required ? ', wajib' : ''}).` })
      continue
    }
    changes.push(...fieldChanges(was, field))
  }

  const order = (from: Definition, other: Map<string, Field>) => from.fields.map(f => f.name).filter(name => other.has(name)).join()
  if (order(before, next) !== order(after, old)) changes.push({ kind: 'change', message: 'Urutan field berubah.' })
  return changes
}

function fieldChanges(before: Field, after: Field): DefinitionChange[] {
  const field = after.name
  const change = (message: string): DefinitionChange => ({ kind: 'change', field, message })
  if (before.type !== after.type) return [change(`Jenis field “${after.label}” berubah dari ${FIELD_TYPE_LABEL[before.type]} ke ${FIELD_TYPE_LABEL[after.type]}.`)]
  const changes: DefinitionChange[] = []
  if (before.label !== after.label) changes.push(change(`Label field “${before.label}” menjadi “${after.label}”.`))
  if (!!before.required !== !!after.required) changes.push(change(`Field “${after.label}” ${after.required ? 'menjadi wajib' : 'tidak lagi wajib'}.`))
  if (!!before.public !== !!after.public) changes.push(change(`Field “${after.label}” menjadi ${after.public ? 'publik' : 'privat'}.`))
  const a = before as Record<string, unknown>
  const b = after as Record<string, unknown>
  for (const key of RULE_KEYS) {
    if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) changes.push(change(`Aturan ${key} field “${after.label}” berubah.`))
  }
  return changes
}
