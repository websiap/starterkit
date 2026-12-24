// Runs inside the Db Durable Object. The tree belongs to the family, not to an account: every signed-in account reads
// all of it; writes need edit access (an admin, or a member with `silsilah_access.can_edit`).
// Every update and delete carries the row's `version`. Do not `await` between a check and the write that depends on it.
import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import {
  conflictMessage, isError, MESSAGES,
  type AccessInfo, type AccessRow, type PersonListRow, type Actor, type Change, type ChangeAction, type ChangeEntity, type ChangesPage, type DeleteResult,
  type DuplicatePair, type DuplicateSide, SHARE_MAX_DAYS, type Share, type SharedIndex, type SharedName, type SharedPerson, type ExportData, type MergeResult, type UndoResult, type ImportDone, type ImportStaged, IMPORT_LIMITS, importTooLarge, type PersonDetail, type PersonWrite, type RelationshipWrite, type SilsilahError, type TreeData,
} from './contract'
import { findPairs } from './duplicates'
import { DIRECT_ROLE_DEFAULTS } from './shared/relationshipRoles'
import { siblingParentLinks } from './shared/siblings'
import type { DirectRole, FamilyRelationship, Gender, Person, RelationshipKind, RelationshipSubtype } from './shared/types'
import {
  checkRelationshipDates, createsAncestorCycle, isSubtypeOf, KINDS, LIMITS, parsePersonFields, parseRelationshipChange, parseRelationshipCreate, relationshipEndpoints, relationshipSignature,
  type Checked as Parsed, type PersonFields, type RelationshipCreate,
} from './shared/validation'

const HISTORY_LIMIT = 10_000
const PAGE = 50
// The one person added, their partner or spouse as co-parent, and the brothers and sisters who share a new parent.
const RELATIONS_PER_CREATE = 20

type PersonRow = {
  id: string; display_name: string; gender: Gender; birth_date: string | null; birth_date_precision: Person['birthDatePrecision']
  death_date: string | null; is_deceased: number; birth_order: number | null; notes: string; address_line: string; city: string
  province: string; country: string; postal_code: string; photo_key: string | null; created_at: string; updated_by: string | null; version: number
}
type RelationshipRow = {
  id: string; from_person_id: string; to_person_id: string; kind: RelationshipKind; subtype: RelationshipSubtype
  marriage_date: string | null; divorce_date: string | null; created_at: string; version: number
}

const PERSON_COLUMNS = `id, display_name, gender, birth_date, birth_date_precision, death_date, is_deceased, birth_order, notes,
  address_line, city, province, country, postal_code, photo_key, created_at, updated_by, version`
const RELATIONSHIP_COLUMNS = 'id, from_person_id, to_person_id, kind, subtype, marriage_date, divorce_date, created_at, version'

const fail = (status: SilsilahError['status'], error: string): SilsilahError => ({ error, status })
const now = () => new Date().toISOString()

// ---- Access ----------------------------------------------------------------------------------------------------

export function canEdit(sql: SqlStorage, actor: Actor): boolean {
  if (actor.admin) return true
  return sql.exec<{ can_edit: number }>('SELECT can_edit FROM silsilah_access WHERE user_id = ?', actor.id).toArray()[0]?.can_edit === 1
}

/** An error for a viewer's write, or null when the actor may write. */
const requireEditor = (sql: SqlStorage, actor: Actor) => (canEdit(sql, actor) ? null : fail(403, MESSAGES.forbidden))

// ---- Mapping rows ----------------------------------------------------------------------------------------------

/** Birth date and address of a living person are left out for a viewer when the setting asks for it. */
const hidesLiving = (sql: SqlStorage, actor: Actor) => !canEdit(sql, actor) && getSetting(sql, 'silsilah.hideLivingDetails')

function toPerson(row: PersonRow, hideLiving: boolean, withNotes: boolean): Person {
  const living = row.is_deceased === 0 && row.death_date === null
  const hide = hideLiving && living
  return {
    id: row.id,
    displayName: row.display_name,
    gender: row.gender,
    createdAt: row.created_at,
    birthDatePrecision: row.birth_date_precision,
    notes: withNotes && !hide ? row.notes : '',
    addressLine: hide ? '' : row.address_line,
    city: hide ? '' : row.city,
    province: hide ? '' : row.province,
    country: hide ? '' : row.country,
    postalCode: hide ? '' : row.postal_code,
    isDeceased: row.is_deceased === 1 || row.death_date !== null,
    version: row.version,
    ...(row.birth_date && !hide ? { birthDate: row.birth_date } : {}),
    ...(row.birth_order !== null ? { birthOrderOverride: row.birth_order } : {}),
    ...(row.death_date ? { deathDate: row.death_date } : {}),
    ...(row.photo_key ? { photoKey: row.photo_key } : {}),
  }
}

const toRelationship = (row: RelationshipRow): FamilyRelationship => ({
  id: row.id,
  fromPersonId: row.from_person_id,
  toPersonId: row.to_person_id,
  kind: row.kind,
  subtype: row.subtype,
  createdAt: row.created_at,
  version: row.version,
  ...(row.marriage_date ? { marriageDate: row.marriage_date } : {}),
  ...(row.divorce_date ? { divorceDate: row.divorce_date } : {}),
})

const personRow = (sql: SqlStorage, id: string) => sql.exec<PersonRow>(`SELECT ${PERSON_COLUMNS} FROM silsilah_people WHERE id = ?`, id).toArray()[0] ?? null
const relationshipRow = (sql: SqlStorage, id: string) => sql.exec<RelationshipRow>(`SELECT ${RELATIONSHIP_COLUMNS} FROM silsilah_relationships WHERE id = ?`, id).toArray()[0] ?? null
const relationshipsOf = (sql: SqlStorage, personId: string) => sql.exec<RelationshipRow>(
  `SELECT ${RELATIONSHIP_COLUMNS} FROM silsilah_relationships WHERE from_person_id = ?1 OR to_person_id = ?1 ORDER BY created_at, id`, personId).toArray().map(toRelationship)

// ---- Revision and history --------------------------------------------------------------------------------------

export function revision(sql: SqlStorage): number {
  return Number(sql.exec<{ value: string }>("SELECT value FROM silsilah_meta WHERE key = 'revision'").one().value)
}

/** Raises the revision. Called once per successful write, in the same write as the change. */
function bump(sql: SqlStorage): number {
  return Number(sql.exec<{ value: string }>("UPDATE silsilah_meta SET value = CAST(value AS INTEGER) + 1 WHERE key = 'revision' RETURNING value").one().value)
}

/** How to take a change back. Stored as JSON beside the history line; a change without one cannot be undone. */
type Undo =
  | { kind: 'deletePerson'; id: string; version: number }
  | { kind: 'revertPerson'; id: string; columns: Record<string, string | number | null>; version: number }
  | { kind: 'restorePerson'; person: PersonRow; relationships: RelationshipRow[] }
  | { kind: 'deleteRelationship'; id: string; version: number }
  | { kind: 'revertRelationship'; id: string; old: Pick<RelationshipRow, 'subtype' | 'marriage_date' | 'divorce_date'>; version: number }
  | { kind: 'restoreRelationship'; row: RelationshipRow }

/**
 * `batch` ties the lines of one action together (a person made with its relationships): undo takes the whole batch back.
 * `photoKey` is the photo the line can give back; its bytes are kept until the line is undone or pruned.
 */
function log(sql: SqlStorage, actor: Actor, action: ChangeAction, entity: ChangeEntity, entityId: string | null, summary: string, undo?: Undo, batch?: string, photoKey?: string | null): void {
  sql.exec('INSERT INTO silsilah_changes (at, user_id, user_name, action, entity, entity_id, summary, undo, batch, photo_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    now(), actor.id, actor.name, action, entity, entityId, summary, undo ? JSON.stringify(undo) : null, batch ?? null, photoKey ?? null)
  const pruned = sql.exec<{ photo_key: string | null }>('DELETE FROM silsilah_changes WHERE id <= (SELECT MAX(id) FROM silsilah_changes) - ? RETURNING photo_key', HISTORY_LIMIT).toArray()
  for (const line of pruned) dropUnusedPhoto(sql, line.photo_key)
}

// ---- Photos ----------------------------------------------------------------------------------------------------
// Kept by content name, so people with the same picture share one row.

export type Photo = { key: string; bytes: ArrayBuffer }

export function readPhoto(sql: SqlStorage, key: string): ArrayBuffer | null {
  return sql.exec<{ bytes: ArrayBuffer }>('SELECT bytes FROM silsilah_photos WHERE key = ?', key).toArray()[0]?.bytes ?? null
}

/** Unused: no person shows it and no history line can still give it back. */
const UNUSED = `NOT EXISTS (SELECT 1 FROM silsilah_people p WHERE p.photo_key = silsilah_photos.key)
  AND NOT EXISTS (SELECT 1 FROM silsilah_changes c WHERE c.photo_key = silsilah_photos.key AND c.undone = 0)`

function dropUnusedPhoto(sql: SqlStorage, key: string | null): void {
  if (key) sql.exec(`DELETE FROM silsilah_photos WHERE key = ? AND ${UNUSED}`, key)
}

/** For a write that can leave several photos behind (undo, replacing the tree). Reads every photo row. */
const dropUnusedPhotos = (sql: SqlStorage) => { sql.exec(`DELETE FROM silsilah_photos WHERE ${UNUSED}`) }

type ChangeRow = { id: number; at: string; user_id: number | null; user_name: string; action: ChangeAction; entity: ChangeEntity; entity_id: string | null; summary: string; undone: number }
const toChange = (row: ChangeRow): Change => ({ id: row.id, at: row.at, userId: row.user_id, userName: row.user_name, action: row.action, entity: row.entity, entityId: row.entity_id, summary: row.summary, undone: row.undone === 1 })

export function listChanges(sql: SqlStorage, options: { cursor?: number; userId?: number; action?: string; entityId?: string; limit?: number }): ChangesPage {
  const where: string[] = []
  const params: (string | number)[] = []
  if (options.cursor !== undefined) { where.push('id < ?'); params.push(options.cursor) }
  if (options.userId !== undefined) { where.push('user_id = ?'); params.push(options.userId) }
  if (options.action) { where.push('action = ?'); params.push(options.action) }
  if (options.entityId) { where.push('entity_id = ?'); params.push(options.entityId) }
  const limit = Math.min(Math.max(options.limit ?? PAGE, 1), 200)
  const rows = sql.exec<ChangeRow>(
    `SELECT id, at, user_id, user_name, action, entity, entity_id, summary, undone FROM silsilah_changes ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`,
    ...params, limit + 1).toArray()
  const page = rows.slice(0, limit)
  return { changes: page.map(toChange), nextCursor: rows.length > limit ? page[page.length - 1].id : null }
}

// ---- Reading ---------------------------------------------------------------------------------------------------

/** What the client cache keys on: the revision, and whether this caller sees the living people's details. */
export function treeTag(sql: SqlStorage, actor: Actor): string {
  return `${revision(sql)}-${hidesLiving(sql, actor) ? 'h' : 'f'}`
}

export function readTree(sql: SqlStorage, actor: Actor): TreeData {
  const hide = hidesLiving(sql, actor)
  return {
    revision: revision(sql),
    people: sql.exec<PersonRow>(`SELECT ${PERSON_COLUMNS} FROM silsilah_people ORDER BY created_at, id`).toArray().map((row) => toPerson(row, hide, false)),
    relationships: sql.exec<RelationshipRow>(`SELECT ${RELATIONSHIP_COLUMNS} FROM silsilah_relationships ORDER BY created_at, id`).toArray().map(toRelationship),
  }
}

export function readPerson(sql: SqlStorage, actor: Actor, id: string): PersonDetail | SilsilahError {
  const row = personRow(sql, id)
  if (!row) return fail(404, MESSAGES.personMissing)
  return { person: toPerson(row, hidesLiving(sql, actor), true), relationships: relationshipsOf(sql, id), changes: listChanges(sql, { entityId: id, limit: 20 }).changes }
}

// ---- People ----------------------------------------------------------------------------------------------------

const biologicalParents = (sql: SqlStorage) => (personId: string) =>
  sql.exec<{ from_person_id: string }>("SELECT from_person_id FROM silsilah_relationships WHERE to_person_id = ? AND kind = 'parent' AND subtype = 'biologicalParent'", personId).toArray().map((row) => row.from_person_id)

const nameOf = (sql: SqlStorage, id: string) => sql.exec<{ display_name: string }>('SELECT display_name FROM silsilah_people WHERE id = ?', id).toArray()[0]?.display_name ?? ''

type PersonFieldInput = Partial<PersonFields>
const SET: Record<keyof PersonFields, string> = {
  displayName: 'display_name', gender: 'gender', birthDate: 'birth_date', birthDatePrecision: 'birth_date_precision', deathDate: 'death_date',
  isDeceased: 'is_deceased', birthOrderOverride: 'birth_order', notes: 'notes', addressLine: 'address_line', city: 'city', province: 'province',
  country: 'country', postalCode: 'postal_code',
}

type Ends = ReturnType<typeof relationshipEndpoints>
type Checked = { ends: Ends; create: RelationshipCreate; text: string }

/**
 * Checks a validated relationship against the stored tree without writing: both people exist, no duplicate, no ancestor
 * cycle. `pending` holds biological parent links of the same request that are not stored yet.
 */
function checkRelationship(
  sql: SqlStorage, create: RelationshipCreate,
  batch: { pending: Map<string, string[]>; seen: Set<string>; fresh?: { id: string; name: string } } = { pending: new Map(), seen: new Set() },
): Checked | SilsilahError {
  const { pending, seen, fresh } = batch
  const { personId, relativeId, role } = create
  const name = (id: string) => (fresh && id === fresh.id ? fresh.name : nameOf(sql, id))
  const person = name(personId)
  const relative = name(relativeId)
  if (!person || !relative) return fail(404, MESSAGES.personMissing)
  const ends = relationshipEndpoints(personId, relativeId, role)
  const signature = relationshipSignature(ends.kind, ends.fromPersonId, ends.toPersonId)
  const stored = sql.exec(
    `SELECT 1 FROM silsilah_relationships WHERE kind = ?1 AND CASE WHEN ?1 = 'parent' THEN from_person_id = ?2 AND to_person_id = ?3
       ELSE min(from_person_id, to_person_id) = min(?2, ?3) AND max(from_person_id, to_person_id) = max(?2, ?3) END LIMIT 1`,
    ends.kind, ends.fromPersonId, ends.toPersonId).toArray().length > 0
  if (stored || seen.has(signature)) return fail(400, MESSAGES.duplicate)
  if (ends.subtype === 'biologicalParent') {
    const parentsOf = biologicalParents(sql)
    if (createsAncestorCycle(ends.fromPersonId, ends.toPersonId, (id) => [...parentsOf(id), ...(pending.get(id) ?? [])])) {
      return fail(400, `Tidak bisa: ${name(ends.fromPersonId)} adalah keturunan ${name(ends.toPersonId)}.`)
    }
    pending.set(ends.toPersonId, [...(pending.get(ends.toPersonId) ?? []), ends.fromPersonId])
  }
  seen.add(signature)
  return { ends, create, text: `${person} dan ${relative}` }
}

function writeRelationship(sql: SqlStorage, actor: Actor, checked: Checked, batch?: string): FamilyRelationship {
  const { ends, create } = checked
  const id = crypto.randomUUID()
  const stamp = now()
  sql.exec(
    `INSERT INTO silsilah_relationships (id, from_person_id, to_person_id, kind, subtype, marriage_date, divorce_date, created_at, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, ends.fromPersonId, ends.toPersonId, ends.kind, ends.subtype, create.marriageDate, create.divorceDate, stamp, stamp, actor.name)
  log(sql, actor, 'create', 'relationship', id, `Menambah hubungan ${checked.text}.`, { kind: 'deleteRelationship', id, version: 1 }, batch)
  return toRelationship(relationshipRow(sql, id)!)
}

/**
 * A "brother" or "sister" as the links to write: parent links when the parents of either are recorded (and they do not
 * differ), so the tree draws the two as children of the same parents; else the sibling link as asked. Every other role
 * comes back unchanged.
 */
function asParentLinks(sql: SqlStorage, create: RelationshipCreate, fresh?: string): RelationshipCreate[] | SilsilahError {
  if (create.role !== 'brother' && create.role !== 'sister') return [create]
  const parentsOf = biologicalParents(sql)
  const links = siblingParentLinks(parentsOf(create.personId), create.relativeId === fresh ? [] : parentsOf(create.relativeId))
  if (!links) return [create]
  if (!links.toFirst.length && !links.toSecond.length) return fail(400, 'Keduanya sudah tercatat bersaudara: orang tuanya sama.')
  const child = (parentId: string, childId: string): RelationshipCreate =>
    ({ personId: parentId, relativeId: childId, role: create.role === 'sister' ? 'daughter' : 'son', marriageDate: null, divorceDate: null })
  return [...links.toSecond.map((id) => child(id, create.relativeId)), ...links.toFirst.map((id) => child(id, create.personId))]
}

/**
 * Creates a person. `relations` link the new person to people already in the tree, in the same write: each is
 * `{ ofPersonId, role, marriageDate?, divorceDate? }`, meaning "the new person is the `role` of `ofPersonId`".
 * Everything is checked before anything is written, so a refused relation leaves no half-made person behind.
 */
export function createPerson(sql: SqlStorage, actor: Actor, body: unknown, relations: unknown[] = []): PersonWrite | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const checked = parsePersonFields(body)
  if (!checked.ok) return fail(400, checked.error)
  if (relations.length > RELATIONS_PER_CREATE) return fail(400, 'Terlalu banyak hubungan sekaligus.')
  const id = crypto.randomUUID()
  const batch = { pending: new Map<string, string[]>(), seen: new Set<string>(), fresh: { id, name: checked.value.displayName! } }
  const plan: Checked[] = []
  let asked: DirectRole | undefined
  for (const relation of relations) {
    const input = relation && typeof relation === 'object' && !Array.isArray(relation) ? (relation as Record<string, unknown>) : {}
    const parsed = parseRelationshipCreate({ ...input, personId: input.ofPersonId, relativeId: id })
    if (!parsed.ok) return fail(400, parsed.error)
    asked ??= parsed.value.role
    if (!personRow(sql, parsed.value.personId)) return fail(404, MESSAGES.personMissing)
    const links = asParentLinks(sql, parsed.value, id)
    if (isError(links)) return links
    for (const link of links) {
      const planned = checkRelationship(sql, link, batch)
      if (isError(planned)) return planned
      plan.push(planned)
    }
  }
  const fields = checked.value
  // The first relation also gives the new person's gender ("father" is male), unless the caller sent one.
  const gender = fields.gender ?? (asked ? DIRECT_ROLE_DEFAULTS[asked].gender : 'unspecified')
  const stamp = now()
  sql.exec(
    `INSERT INTO silsilah_people (id, display_name, gender, birth_date, birth_date_precision, death_date, is_deceased, birth_order, notes,
       address_line, city, province, country, postal_code, created_at, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, fields.displayName!, gender, fields.birthDate ?? null, fields.birthDatePrecision ?? 'exact', fields.deathDate ?? null,
    fields.isDeceased ? 1 : 0, fields.birthOrderOverride ?? null, fields.notes ?? '', fields.addressLine ?? '', fields.city ?? '', fields.province ?? '',
    fields.country ?? '', fields.postalCode ?? '', stamp, stamp, actor.name)
  const group = crypto.randomUUID()
  log(sql, actor, 'create', 'person', id, `Menambah ${fields.displayName}.`, { kind: 'deletePerson', id, version: 1 }, group)
  const created = plan.map((item) => writeRelationship(sql, actor, item, group))
  return { person: toPerson(personRow(sql, id)!, false, true), relationships: created, revision: bump(sql) }
}

export function updatePerson(sql: SqlStorage, actor: Actor, id: string, version: unknown, body: unknown): PersonWrite | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const current = personRow(sql, id)
  if (!current) return fail(404, MESSAGES.personMissing)
  if (version !== current.version) return fail(409, conflictMessage(current.updated_by))
  const checked = parsePersonFields(body, { partial: true, current: { birthDate: current.birth_date, deathDate: current.death_date } })
  if (!checked.ok) return fail(400, checked.error)
  const fields: PersonFieldInput = checked.value
  const columns = Object.keys(fields) as (keyof PersonFields)[]
  if (columns.length > 0) {
    const values = columns.map((key) => (key === 'isDeceased' ? (fields[key] ? 1 : 0) : (fields[key] as string | number | null)))
    sql.exec(
      `UPDATE silsilah_people SET ${columns.map((key) => `${SET[key]} = ?`).join(', ')}, updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ?`,
      ...values, now(), actor.name, id)
    const columnsBefore = Object.fromEntries(columns.map((key) => [SET[key], (current as unknown as Record<string, string | number | null>)[SET[key]]!]))
    log(sql, actor, 'update', 'person', id, `Mengubah ${fields.displayName ?? current.display_name}.`, { kind: 'revertPerson', id, columns: columnsBefore, version: current.version + 1 })
  }
  const rev = columns.length > 0 ? bump(sql) : revision(sql)
  return { person: toPerson(personRow(sql, id)!, false, true), relationships: relationshipsOf(sql, id), revision: rev }
}

export function deletePerson(sql: SqlStorage, actor: Actor, id: string, version: unknown): DeleteResult | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const current = personRow(sql, id)
  if (!current) return fail(404, MESSAGES.personMissing)
  if (version !== current.version) return fail(409, conflictMessage(current.updated_by))
  const relationshipsBefore = sql.exec<RelationshipRow>(`SELECT ${RELATIONSHIP_COLUMNS} FROM silsilah_relationships WHERE from_person_id = ?1 OR to_person_id = ?1`, id).toArray()
  sql.exec('DELETE FROM silsilah_people WHERE id = ?', id)
  log(sql, actor, 'delete', 'person', id, `Menghapus ${current.display_name}.`, { kind: 'restorePerson', person: current, relationships: relationshipsBefore }, undefined, current.photo_key)
  return { deleted: true, revision: bump(sql) }
}

/** Sets (or, with null, removes) the profile photo, storing its bytes in the same write. */
export function setPhoto(sql: SqlStorage, actor: Actor, id: string, photo: Photo | null): PersonWrite | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const current = personRow(sql, id)
  if (!current) return fail(404, MESSAGES.personMissing)
  if (photo) sql.exec('INSERT OR IGNORE INTO silsilah_photos (key, bytes) VALUES (?, ?)', photo.key, photo.bytes)
  sql.exec('UPDATE silsilah_people SET photo_key = ?, updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ?', photo?.key ?? null, now(), actor.name, id)
  log(sql, actor, 'update', 'person', id, photo ? `Mengganti foto ${current.display_name}.` : `Menghapus foto ${current.display_name}.`,
    { kind: 'revertPerson', id, columns: { photo_key: current.photo_key }, version: current.version + 1 }, undefined, current.photo_key)
  return { person: toPerson(personRow(sql, id)!, false, true), relationships: relationshipsOf(sql, id), revision: bump(sql) }
}

// ---- Relationships ---------------------------------------------------------------------------------------------

export function createRelationship(sql: SqlStorage, actor: Actor, body: unknown): RelationshipWrite | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const parsed = parseRelationshipCreate(body)
  if (!parsed.ok) return fail(400, parsed.error)
  if (!personRow(sql, parsed.value.personId) || !personRow(sql, parsed.value.relativeId)) return fail(404, MESSAGES.personMissing)
  const links = asParentLinks(sql, parsed.value)
  if (isError(links)) return links
  const batch = { pending: new Map<string, string[]>(), seen: new Set<string>() }
  const plan: Checked[] = []
  for (const link of links) {
    const planned = checkRelationship(sql, link, batch)
    if (isError(planned)) return planned
    plan.push(planned)
  }
  const group = plan.length > 1 ? crypto.randomUUID() : undefined
  const [first] = plan.map((item) => writeRelationship(sql, actor, item, group))
  return { relationship: first!, revision: bump(sql) }
}

export function updateRelationship(sql: SqlStorage, actor: Actor, id: string, version: unknown, body: unknown): RelationshipWrite | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const current = relationshipRow(sql, id)
  if (!current) return fail(404, MESSAGES.relationshipMissing)
  if (version !== current.version) return fail(409, conflictMessage(sql.exec<{ updated_by: string | null }>('SELECT updated_by FROM silsilah_relationships WHERE id = ?', id).one().updated_by))
  const checked = parseRelationshipChange(body, { kind: current.kind, subtype: current.subtype, marriageDate: current.marriage_date, divorceDate: current.divorce_date })
  if (!checked.ok) return fail(400, checked.error)
  const { subtype, marriageDate, divorceDate } = checked.value
  if (subtype === 'biologicalParent' && current.subtype !== 'biologicalParent' && createsAncestorCycle(current.from_person_id, current.to_person_id, biologicalParents(sql))) {
    return fail(400, `Tidak bisa: ${nameOf(sql, current.from_person_id)} adalah keturunan ${nameOf(sql, current.to_person_id)}.`)
  }
  sql.exec('UPDATE silsilah_relationships SET subtype = ?, marriage_date = ?, divorce_date = ?, updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ?',
    subtype, marriageDate, divorceDate, now(), actor.name, id)
  log(sql, actor, 'update', 'relationship', id, `Mengubah hubungan ${nameOf(sql, current.from_person_id)} dan ${nameOf(sql, current.to_person_id)}.`,
    { kind: 'revertRelationship', id, old: { subtype: current.subtype, marriage_date: current.marriage_date, divorce_date: current.divorce_date }, version: current.version + 1 })
  return { relationship: toRelationship(relationshipRow(sql, id)!), revision: bump(sql) }
}

export function deleteRelationship(sql: SqlStorage, actor: Actor, id: string, version: unknown): DeleteResult | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const current = relationshipRow(sql, id)
  if (!current) return fail(404, MESSAGES.relationshipMissing)
  if (version !== current.version) return fail(409, conflictMessage(sql.exec<{ updated_by: string | null }>('SELECT updated_by FROM silsilah_relationships WHERE id = ?', id).one().updated_by))
  sql.exec('DELETE FROM silsilah_relationships WHERE id = ?', id)
  log(sql, actor, 'delete', 'relationship', id, `Menghapus hubungan ${nameOf(sql, current.from_person_id)} dan ${nameOf(sql, current.to_person_id)}.`, { kind: 'restoreRelationship', row: current })
  return { deleted: true, revision: bump(sql) }
}

// ---- Edit access and "Ini saya" --------------------------------------------------------------------------------

export function myAccess(sql: SqlStorage, actor: Actor): AccessInfo {
  const row = sql.exec<{ can_edit: number; person_id: string | null }>('SELECT can_edit, person_id FROM silsilah_access WHERE user_id = ?', actor.id).toArray()[0]
  return { canEdit: actor.admin || row?.can_edit === 1, personId: row?.person_id ?? null }
}

export function listAccess(sql: SqlStorage, actor: Actor): AccessRow[] | SilsilahError {
  if (!actor.admin) return fail(403, MESSAGES.adminOnly)
  return sql.exec<{ id: number; username: string; role: 'admin' | 'member'; active: number; can_edit: number | null; person_id: string | null }>(
    `SELECT users.id, users.username, users.role, users.active, silsilah_access.can_edit, silsilah_access.person_id
     FROM users LEFT JOIN silsilah_access ON silsilah_access.user_id = users.id ORDER BY users.username`).toArray()
    .map((row) => ({ userId: row.id, username: row.username, role: row.role, active: row.active === 1, canEdit: row.role === 'admin' || row.can_edit === 1, personId: row.person_id }))
}

/**
 * An admin changes anyone's edit access or linked person; a member changes only their own linked person.
 * `personId: null` unlinks. A person is linked to at most one account.
 */
export function setAccess(sql: SqlStorage, actor: Actor, userId: number, body: unknown): AccessRow | SilsilahError {
  const input = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  if (!input) return fail(400, 'Data akses tidak valid.')
  const own = userId === actor.id
  if (!actor.admin && !own) return fail(403, MESSAGES.adminOnly)
  if (input.canEdit !== undefined && (!actor.admin || typeof input.canEdit !== 'boolean')) {
    return actor.admin ? fail(400, 'Hak sunting tidak valid.') : fail(403, MESSAGES.adminOnly)
  }
  const user = sql.exec<{ id: number; username: string; role: 'admin' | 'member'; active: number }>('SELECT id, username, role, active FROM users WHERE id = ?', userId).toArray()[0]
  if (!user) return fail(404, 'Akun tidak ditemukan.')
  if (input.personId !== undefined && input.personId !== null) {
    if (typeof input.personId !== 'string' || !personRow(sql, input.personId)) return fail(404, MESSAGES.personMissing)
    const taken = sql.exec<{ user_id: number }>('SELECT user_id FROM silsilah_access WHERE person_id = ? AND user_id <> ?', input.personId, userId).toArray()[0]
    if (taken) return fail(400, 'Orang ini sudah ditautkan ke akun lain.')
  }
  sql.exec('INSERT OR IGNORE INTO silsilah_access (user_id) VALUES (?)', userId)
  if (input.canEdit !== undefined) sql.exec('UPDATE silsilah_access SET can_edit = ? WHERE user_id = ?', input.canEdit ? 1 : 0, userId)
  if (input.personId !== undefined) sql.exec('UPDATE silsilah_access SET person_id = ? WHERE user_id = ?', input.personId, userId)
  const row = sql.exec<{ can_edit: number; person_id: string | null }>('SELECT can_edit, person_id FROM silsilah_access WHERE user_id = ?', userId).one()
  return { userId, username: user.username, role: user.role, active: user.active === 1, canEdit: user.role === 'admin' || row.can_edit === 1, personId: row.person_id }
}

// ---- The people list -------------------------------------------------------------------------------------------

const DECEASED = '(CASE WHEN is_deceased = 1 OR death_date IS NOT NULL THEN 1 ELSE 0 END)'

/** `search` is the raw query string (q, sort, page, size, gender, status). Viewers get no birth dates of living people when the setting hides them. */
export function listPeople(sql: SqlStorage, actor: Actor, search: string): ListPage<PersonListRow> {
  const hide = hidesLiving(sql, actor)
  const spec: ListSpec = {
    search: 'display_name',
    // With living details hidden, sorting by birth date would reveal their order.
    sort: { name: 'display_name COLLATE NOCASE', birth_date: hide ? 'display_name COLLATE NOCASE' : "COALESCE(birth_date, '9999')" },
    defaultSort: 'name',
    facets: {
      gender: { column: 'gender', values: { female: 'female', male: 'male', unspecified: 'unspecified' } },
      status: { column: DECEASED, values: { living: 0, deceased: 1 } },
    },
  }
  const living = `${DECEASED} = 0`
  const columns = `id, display_name AS name, gender, ${DECEASED} AS deceased, photo_key,
    ${hide ? `CASE WHEN ${living} THEN NULL ELSE birth_date END` : 'birth_date'} AS birth_date, birth_date_precision,
    ${hide ? `CASE WHEN ${living} THEN '' ELSE city END` : 'city'} AS city`
  return listPage<PersonListRow>(sql, 'silsilah_people', columns, spec, parseListQuery(new URLSearchParams(search), spec))
}

// ---- Import ----------------------------------------------------------------------------------------------------
// The browser parses and validates a file, then sends records in chunks. Chunks are checked again and staged in
// `silsilah_import_*` (not in backups); the last chunk moves everything into the tree in this one write. A cut-off
// import leaves the tree as it was.

const ID = /^[A-Za-z0-9_-]{1,64}$/

const stagedPerson = (record: unknown): Parsed<{ id: string; createdAt: string; fields: Partial<PersonFields> }> => {
  const input = record && typeof record === 'object' && !Array.isArray(record) ? (record as Record<string, unknown>) : null
  if (!input || typeof input.id !== 'string' || !ID.test(input.id)) return { ok: false, error: 'ID orang tidak valid.' }
  const fields = parsePersonFields(input)
  if (!fields.ok) return { ok: false, error: `${fields.error} (${String(input.displayName ?? input.id)})` }
  const createdAt = typeof input.createdAt === 'string' && !Number.isNaN(Date.parse(input.createdAt)) ? input.createdAt : now()
  return { ok: true, value: { id: input.id, createdAt, fields: fields.value } }
}

const PEOPLE_PER_STATEMENT = 5

function stagePeople(sql: SqlStorage, rows: { id: string; createdAt: string; fields: Partial<PersonFields> }[]): void {
  for (let from = 0; from < rows.length; from += PEOPLE_PER_STATEMENT) {
    const part = rows.slice(from, from + PEOPLE_PER_STATEMENT)
    sql.exec(
      `INSERT INTO silsilah_import_people (id, display_name, gender, birth_date, birth_date_precision, death_date, is_deceased, birth_order, notes, address_line, city, province, country, postal_code, created_at)
       VALUES ${part.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
      ...part.flatMap(({ id, createdAt, fields: f }) => [
        id, f.displayName!, f.gender ?? 'unspecified', f.birthDate ?? null, f.birthDatePrecision ?? 'exact', f.deathDate ?? null, f.isDeceased ? 1 : 0, f.birthOrderOverride ?? null,
        f.notes ?? '', f.addressLine ?? '', f.city ?? '', f.province ?? '', f.country ?? '', f.postalCode ?? '', createdAt,
      ]))
  }
}

function stageRelationship(sql: SqlStorage, record: unknown): string | null {
  const input = record && typeof record === 'object' && !Array.isArray(record) ? (record as Record<string, unknown>) : null
  if (!input || typeof input.id !== 'string' || !ID.test(input.id) || typeof input.fromPersonId !== 'string' || typeof input.toPersonId !== 'string') return 'Data hubungan tidak valid.'
  if (input.fromPersonId === input.toPersonId) return 'Seseorang tidak bisa berhubungan dengan dirinya sendiri.'
  const kind = input.kind as RelationshipKind
  if (!KINDS.includes(kind) || !isSubtypeOf(kind, input.subtype)) return 'Jenis hubungan tidak valid.'
  const dates = checkRelationshipDates(kind, input.subtype, input.marriageDate, input.divorceDate)
  if (!dates.ok) return dates.error
  const created = typeof input.createdAt === 'string' && !Number.isNaN(Date.parse(input.createdAt)) ? input.createdAt : now()
  try {
    sql.exec('INSERT INTO silsilah_import_relationships (id, from_person_id, to_person_id, kind, subtype, marriage_date, divorce_date, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      input.id, input.fromPersonId, input.toPersonId, kind, input.subtype, dates.value.marriageDate, dates.value.divorceDate, created)
  } catch {
    return MESSAGES.duplicate
  }
  return null
}

const clearStaging = (sql: SqlStorage) => {
  sql.exec('DELETE FROM silsilah_import_relationships')
  sql.exec('DELETE FROM silsilah_import_people')
  sql.exec('DELETE FROM silsilah_import_state')
}

/**
 * `{ importId, mode: 'fill' | 'replace', people?, relationships?, last?, confirmTitle? }`. The first chunk of a new `importId`
 * starts over (an older unfinished import is dropped). `last: true` commits. `fill` needs an empty tree; `replace`
 * needs `confirmTitle` equal to the tree's title. Admin only.
 */
export function importChunk(sql: SqlStorage, actor: Actor, body: unknown): ImportStaged | ImportDone | SilsilahError {
  if (!actor.admin) return fail(403, MESSAGES.adminOnly)
  const input = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  if (!input || typeof input.importId !== 'string' || !/^[A-Za-z0-9_-]{8,64}$/.test(input.importId) || (input.mode !== 'fill' && input.mode !== 'replace')) return fail(400, 'Data impor tidak valid.')
  const people = input.people === undefined ? [] : input.people
  const relationships = input.relationships === undefined ? [] : input.relationships
  if (!Array.isArray(people) || !Array.isArray(relationships) || people.length > IMPORT_LIMITS.chunk || relationships.length > IMPORT_LIMITS.chunk) return fail(400, `Satu kiriman paling banyak ${IMPORT_LIMITS.chunk} orang dan ${IMPORT_LIMITS.chunk} hubungan.`)

  const state = sql.exec<{ import_id: string; people: number; relationships: number }>('SELECT import_id, people, relationships FROM silsilah_import_state WHERE id = 1').toArray()[0]
  if (state?.import_id !== input.importId) {
    // The first chunk says how large the whole file is, so one that is too large writes nothing at all.
    const total = (input.total ?? {}) as { people?: unknown; relationships?: unknown }
    if (typeof total.people !== 'number' || typeof total.relationships !== 'number') return fail(400, 'Data impor tidak valid. Muat ulang halaman, lalu coba lagi.')
    const tooLarge = importTooLarge(total.people, total.relationships)
    if (tooLarge) return fail(400, tooLarge)
    // A different import id is a new import. Staging is not in backups, so clearing it is safe.
    clearStaging(sql)
    sql.exec("INSERT INTO silsilah_import_state (id, import_id, mode) VALUES (1, ?, ?)", input.importId, input.mode)
  }
  const staged = sql.exec<{ people: number; relationships: number }>('SELECT people, relationships FROM silsilah_import_state WHERE id = 1').one()
  const over = importTooLarge(staged.people + people.length, staged.relationships + relationships.length)
  if (over) {
    clearStaging(sql)
    return fail(400, over)
  }

  const rows: { id: string; createdAt: string; fields: Partial<PersonFields> }[] = []
  for (const record of people) {
    const checked = stagedPerson(record)
    if (!checked.ok) { clearStaging(sql); return fail(400, checked.error) }
    rows.push(checked.value)
  }
  try {
    stagePeople(sql, rows)
  } catch {
    clearStaging(sql)
    return fail(400, 'Ada ID orang yang dipakai dua kali di berkas ini.')
  }
  for (const record of relationships) {
    const problem = stageRelationship(sql, record)
    if (problem) { clearStaging(sql); return fail(400, problem) }
  }
  sql.exec('UPDATE silsilah_import_state SET people = people + ?, relationships = relationships + ? WHERE id = 1', rows.length, relationships.length)

  if (input.last !== true) {
    const now2 = sql.exec<{ people: number; relationships: number }>('SELECT people, relationships FROM silsilah_import_state WHERE id = 1').one()
    return { staged: now2 }
  }
  return commitImport(sql, actor, input.mode, typeof input.confirmTitle === 'string' ? input.confirmTitle : '')
}

function commitImport(sql: SqlStorage, actor: Actor, mode: 'fill' | 'replace', confirmTitle: string): ImportDone | SilsilahError {
  const refuse = (error: SilsilahError) => { clearStaging(sql); return error }
  const existing = sql.exec<{ n: number }>('SELECT count(*) AS n FROM silsilah_people').one().n
  if (mode === 'fill' && existing > 0) return refuse(fail(400, 'Silsilah ini sudah berisi orang. Pilih mengganti silsilah, atau kosongkan dulu.'))
  const title = getSetting(sql, 'silsilah.title')
  if (mode === 'replace' && existing > 0 && confirmTitle.trim() !== title.trim()) return refuse(fail(400, 'Ketik judul silsilah dengan tepat untuk mengganti seluruh isinya.'))

  const counts = sql.exec<{ people: number; relationships: number }>('SELECT (SELECT count(*) FROM silsilah_import_people) AS people, (SELECT count(*) FROM silsilah_import_relationships) AS relationships').one()
  if (counts.people === 0) return refuse(fail(400, 'Berkas tidak berisi orang.'))
  const dangling = sql.exec<{ n: number }>(`SELECT count(*) AS n FROM silsilah_import_relationships r
    WHERE NOT EXISTS (SELECT 1 FROM silsilah_import_people p WHERE p.id = r.from_person_id) OR NOT EXISTS (SELECT 1 FROM silsilah_import_people p WHERE p.id = r.to_person_id)`).one().n
  if (dangling > 0) return refuse(fail(400, 'Ada hubungan yang merujuk orang yang tidak ada di berkas.'))

  // A person must not be their own ancestor through biological parents.
  const parents = new Map<string, string[]>()
  for (const row of sql.exec<{ from_person_id: string; to_person_id: string }>("SELECT from_person_id, to_person_id FROM silsilah_import_relationships WHERE kind = 'parent' AND subtype = 'biologicalParent'")) {
    parents.set(row.to_person_id, [...(parents.get(row.to_person_id) ?? []), row.from_person_id])
  }
  const state = new Map<string, 1 | 2>()
  const visit = (start: string): string | null => {
    const stack: { id: string; next: number }[] = [{ id: start, next: 0 }]
    state.set(start, 1)
    while (stack.length) {
      const top = stack[stack.length - 1]!
      const up = parents.get(top.id) ?? []
      if (top.next >= up.length) { state.set(top.id, 2); stack.pop(); continue }
      const parent = up[top.next++]!
      if (state.get(parent) === 1) return parent
      if (!state.has(parent)) { state.set(parent, 1); stack.push({ id: parent, next: 0 }) }
    }
    return null
  }
  for (const id of parents.keys()) {
    if (state.has(id)) continue
    const loop = visit(id)
    if (loop) return refuse(fail(400, `Tidak bisa: ${nameOfStaged(sql, loop)} menjadi keturunannya sendiri.`))
  }

  const replaced = mode === 'replace' && existing > 0
  // Removing a person unlinks their account; someone who is in the file under the same id gets the link back.
  const linked = replaced ? sql.exec<{ user_id: number; person_id: string }>('SELECT user_id, person_id FROM silsilah_access WHERE person_id IS NOT NULL').toArray() : []
  if (replaced) {
    sql.exec('DELETE FROM silsilah_relationships')
    sql.exec('DELETE FROM silsilah_people') // an account linked to one of them is unlinked (ON DELETE SET NULL)
  }
  const stamp = now()
  sql.exec(`INSERT INTO silsilah_people (id, display_name, gender, birth_date, birth_date_precision, death_date, is_deceased, birth_order, notes, address_line, city, province, country, postal_code, created_at, updated_at, updated_by)
    SELECT id, display_name, gender, birth_date, birth_date_precision, death_date, is_deceased, birth_order, notes, address_line, city, province, country, postal_code, created_at, ?, ? FROM silsilah_import_people`, stamp, actor.name)
  sql.exec(`INSERT INTO silsilah_relationships (id, from_person_id, to_person_id, kind, subtype, marriage_date, divorce_date, created_at, updated_at, updated_by)
    SELECT id, from_person_id, to_person_id, kind, subtype, marriage_date, divorce_date, created_at, ?, ? FROM silsilah_import_relationships`, stamp, actor.name)
  for (const link of linked) sql.exec('UPDATE silsilah_access SET person_id = ?1 WHERE user_id = ?2 AND EXISTS (SELECT 1 FROM silsilah_people WHERE id = ?1)', link.person_id, link.user_id)
  clearStaging(sql)
  log(sql, actor, 'import', 'tree', null, `Mengimpor ${counts.people} orang dan ${counts.relationships} hubungan${replaced ? ' (mengganti silsilah)' : ''}.`)
  if (replaced) dropUnusedPhotos(sql)
  return { imported: counts, revision: bump(sql) }
}

const nameOfStaged = (sql: SqlStorage, id: string) => sql.exec<{ display_name: string }>('SELECT display_name FROM silsilah_import_people WHERE id = ?', id).toArray()[0]?.display_name ?? id

// ---- Export ----------------------------------------------------------------------------------------------------

/** Everything an export needs, notes and addresses included (the tree route leaves them out). Viewers get the same hiding as elsewhere. */
export function exportAll(sql: SqlStorage, actor: Actor): ExportData {
  const hide = hidesLiving(sql, actor)
  return {
    title: getSetting(sql, 'silsilah.title'),
    people: sql.exec<PersonRow>(`SELECT ${PERSON_COLUMNS} FROM silsilah_people ORDER BY created_at, id`).toArray().map((row) => toPerson(row, hide, true)),
    relationships: sql.exec<RelationshipRow>(`SELECT ${RELATIONSHIP_COLUMNS} FROM silsilah_relationships ORDER BY created_at, id`).toArray().map(toRelationship),
  }
}

// ---- Undo ------------------------------------------------------------------------------------------------------
// A member may take back their own latest action (everything it wrote, newest first). It is refused, and nothing
// changes, when someone has changed the same records since.

class Refused extends Error {
  constructor(readonly result: SilsilahError) { super(result.error) }
}
const refuse = (message: string): never => { throw new Refused(fail(409, message)) }
const TAKEN = 'Tidak bisa diurungkan: datanya sudah diubah sejak itu.'

function applyUndo(sql: SqlStorage, actor: Actor, undo: Undo): void {
  switch (undo.kind) {
    case 'deletePerson': {
      const row = personRow(sql, undo.id)
      if (!row) return refuse(TAKEN)
      if (row.version !== undo.version || relationshipsOf(sql, undo.id).length > 0) return refuse(TAKEN)
      sql.exec('DELETE FROM silsilah_people WHERE id = ?', undo.id)
      return
    }
    case 'revertPerson': {
      const row = personRow(sql, undo.id)
      if (!row || row.version !== undo.version) return refuse(TAKEN)
      const columns = Object.keys(undo.columns)
      sql.exec(`UPDATE silsilah_people SET ${columns.map((column) => `${column} = ?`).join(', ')}, updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ?`,
        ...columns.map((column) => undo.columns[column]!), now(), actor.name, undo.id)
      return
    }
    case 'restorePerson': {
      const p = undo.person
      if (personRow(sql, p.id)) return refuse(TAKEN)
      const photoKey = p.photo_key && readPhoto(sql, p.photo_key) ? p.photo_key : null
      sql.exec(`INSERT INTO silsilah_people (id, display_name, gender, birth_date, birth_date_precision, death_date, is_deceased, birth_order, notes, address_line, city, province, country, postal_code, photo_key, created_at, updated_at, updated_by, version)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        p.id, p.display_name, p.gender, p.birth_date, p.birth_date_precision, p.death_date, p.is_deceased, p.birth_order, p.notes, p.address_line, p.city, p.province, p.country, p.postal_code,
        photoKey, p.created_at, now(), actor.name, p.version + 1)
      for (const row of undo.relationships) restoreRelationship(sql, actor, row, true)
      return
    }
    case 'deleteRelationship': {
      const row = relationshipRow(sql, undo.id)
      if (!row || row.version !== undo.version) return refuse(TAKEN)
      sql.exec('DELETE FROM silsilah_relationships WHERE id = ?', undo.id)
      return
    }
    case 'revertRelationship': {
      const row = relationshipRow(sql, undo.id)
      if (!row || row.version !== undo.version) return refuse(TAKEN)
      sql.exec('UPDATE silsilah_relationships SET subtype = ?, marriage_date = ?, divorce_date = ?, updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ?',
        undo.old.subtype, undo.old.marriage_date, undo.old.divorce_date, now(), actor.name, undo.id)
      return
    }
    case 'restoreRelationship':
      return restoreRelationship(sql, actor, undo.row, false)
  }
}

/** Puts a deleted relationship back. With `lenient`, one whose other end or slot is gone is left out (a restored person's links). */
function restoreRelationship(sql: SqlStorage, actor: Actor, row: RelationshipRow, lenient: boolean): void {
  const ends = personRow(sql, row.from_person_id) && personRow(sql, row.to_person_id)
  const taken = sql.exec(
    `SELECT 1 FROM silsilah_relationships WHERE id = ?1 OR (kind = ?2 AND CASE WHEN ?2 = 'parent' THEN from_person_id = ?3 AND to_person_id = ?4
       ELSE min(from_person_id, to_person_id) = min(?3, ?4) AND max(from_person_id, to_person_id) = max(?3, ?4) END) LIMIT 1`,
    row.id, row.kind, row.from_person_id, row.to_person_id).toArray().length > 0
  const cycle = row.subtype === 'biologicalParent' && createsAncestorCycle(row.from_person_id, row.to_person_id, biologicalParents(sql))
  if (!ends || taken || cycle) { if (lenient) return; return refuse(TAKEN) }
  sql.exec(`INSERT INTO silsilah_relationships (id, from_person_id, to_person_id, kind, subtype, marriage_date, divorce_date, created_at, updated_at, updated_by, version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, row.id, row.from_person_id, row.to_person_id, row.kind, row.subtype, row.marriage_date, row.divorce_date, row.created_at, now(), actor.name, row.version + 1)
}

/**
 * Takes back the caller's latest action. `storage.transactionSync` makes it all or nothing: a refused step undoes the
 * steps before it.
 */
export function undoLast(sql: SqlStorage, storage: DurableObjectStorage, actor: Actor): UndoResult | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const last = sql.exec<{ id: number; batch: string | null; undo: string | null }>('SELECT id, batch, undo FROM silsilah_changes WHERE user_id = ? AND undone = 0 ORDER BY id DESC LIMIT 1', actor.id).toArray()[0]
  if (!last) return fail(404, 'Tidak ada perubahan yang bisa diurungkan.')
  const lines = last.batch
    ? sql.exec<{ id: number; summary: string; undo: string | null }>('SELECT id, summary, undo FROM silsilah_changes WHERE batch = ? AND user_id = ? AND undone = 0 ORDER BY id DESC', last.batch, actor.id).toArray()
    : sql.exec<{ id: number; summary: string; undo: string | null }>('SELECT id, summary, undo FROM silsilah_changes WHERE id = ?', last.id).toArray()
  if (lines.some((line) => line.undo === null)) return fail(409, `Perubahan terakhir Anda tidak bisa diurungkan: ${lines[0]!.summary}`)
  try {
    return storage.transactionSync(() => {
      for (const line of lines) {
        applyUndo(sql, actor, JSON.parse(line.undo!) as Undo)
        sql.exec('UPDATE silsilah_changes SET undone = 1 WHERE id = ?', line.id)
      }
      const summary = `Mengurungkan: ${lines.map((line) => line.summary).reverse().join(' ')}`.slice(0, 500)
      // The undo's own line is marked undone from the start, so the next undo reaches the action before it.
      sql.exec("INSERT INTO silsilah_changes (at, user_id, user_name, action, entity, entity_id, summary, undone) VALUES (?, ?, ?, 'update', 'tree', NULL, ?, 1)", now(), actor.id, actor.name, summary)
      dropUnusedPhotos(sql)
      return { undone: lines.map((line) => line.summary).reverse(), revision: bump(sql) }
    })
  } catch (error) {
    if (error instanceof Refused) return error.result
    throw error
  }
}

// ---- Duplicates and merging ------------------------------------------------------------------------------------

const sideOf = (sql: SqlStorage, row: PersonRow): DuplicateSide => ({
  id: row.id, displayName: row.display_name, gender: row.gender, birthDate: row.birth_date, birthDatePrecision: row.birth_date_precision, deathDate: row.death_date, city: row.city, version: row.version, photoKey: row.photo_key,
  relationships: sql.exec<{ n: number }>('SELECT count(*) AS n FROM silsilah_relationships WHERE from_person_id = ?1 OR to_person_id = ?1', row.id).one().n,
})

/** People who may be the same person entered twice (editors only: only they can merge). */
export function listDuplicates(sql: SqlStorage, actor: Actor): DuplicatePair[] | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const people = sql.exec<PersonRow>(`SELECT ${PERSON_COLUMNS} FROM silsilah_people`).toArray()
  const links = new Set(sql.exec<{ a: string; b: string }>('SELECT from_person_id AS a, to_person_id AS b FROM silsilah_relationships').toArray().flatMap((row) => [`${row.a}|${row.b}`, `${row.b}|${row.a}`]))
  const rows = new Map(people.map((row) => [row.id, row]))
  return findPairs(people.map((row) => ({ id: row.id, name: row.display_name, gender: row.gender, birthDate: row.birth_date, city: row.city })), (a, b) => links.has(`${a}|${b}`))
    .map((pair) => ({ score: Math.round(pair.score * 100) / 100, a: sideOf(sql, rows.get(pair.a.id)!), b: sideOf(sql, rows.get(pair.b.id)!) }))
}

/**
 * Merges `removeId` into `keepId`: the kept person's empty fields are filled from the other, the other's relationships
 * move over (those that would repeat, loop, or join the two are dropped), an account linked to the other follows, and
 * the other is deleted. Both versions must be current. Not undoable.
 */
export function mergePeople(sql: SqlStorage, actor: Actor, body: unknown): MergeResult | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const input = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  if (!input || typeof input.keepId !== 'string' || typeof input.removeId !== 'string' || input.keepId === input.removeId) return fail(400, 'Pilih dua orang yang berbeda.')
  const keep = personRow(sql, input.keepId)
  const gone = personRow(sql, input.removeId)
  if (!keep || !gone) return fail(404, MESSAGES.personMissing)
  if (input.keepVersion !== keep.version || input.removeVersion !== gone.version) return fail(409, conflictMessage(keep.version !== input.keepVersion ? keep.updated_by : gone.updated_by))

  let moved = 0
  let skipped = 0
  for (const row of sql.exec<RelationshipRow>(`SELECT ${RELATIONSHIP_COLUMNS} FROM silsilah_relationships WHERE from_person_id = ?1 OR to_person_id = ?1`, gone.id).toArray()) {
    const from = row.from_person_id === gone.id ? keep.id : row.from_person_id
    const to = row.to_person_id === gone.id ? keep.id : row.to_person_id
    const repeats = sql.exec(
      `SELECT 1 FROM silsilah_relationships WHERE id <> ?1 AND kind = ?2 AND CASE WHEN ?2 = 'parent' THEN from_person_id = ?3 AND to_person_id = ?4
         ELSE min(from_person_id, to_person_id) = min(?3, ?4) AND max(from_person_id, to_person_id) = max(?3, ?4) END LIMIT 1`, row.id, row.kind, from, to).toArray().length > 0
    // Links move one by one, so a loop through the other person shows up when the last of its links is checked.
    const loops = row.subtype === 'biologicalParent' && createsAncestorCycle(from, to, biologicalParents(sql))
    if (from === to || repeats || loops) { skipped += 1; continue }
    sql.exec('UPDATE silsilah_relationships SET from_person_id = ?, to_person_id = ?, updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ?', from, to, now(), actor.name, row.id)
    moved += 1
  }

  const text = (a: string, b: string) => (a ? a : b)
  const birth = keep.birth_date ?? gone.birth_date
  const death = keep.death_date ?? (gone.death_date && (!birth || gone.death_date >= birth) ? gone.death_date : null)
  const notes = keep.notes && gone.notes && keep.notes !== gone.notes ? `${keep.notes}\n\n${gone.notes}`.slice(0, LIMITS.notes) : text(keep.notes, gone.notes)
  sql.exec(`UPDATE silsilah_people SET birth_date = ?, birth_date_precision = ?, death_date = ?, is_deceased = ?, birth_order = ?, notes = ?, address_line = ?, city = ?, province = ?, country = ?, postal_code = ?,
      photo_key = ?, updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ?`,
    birth, keep.birth_date ? keep.birth_date_precision : gone.birth_date ? gone.birth_date_precision : keep.birth_date_precision, death, keep.is_deceased || gone.is_deceased || death ? 1 : 0,
    keep.birth_order ?? gone.birth_order, notes, text(keep.address_line, gone.address_line), text(keep.city, gone.city), text(keep.province, gone.province), text(keep.country, gone.country),
    text(keep.postal_code, gone.postal_code), keep.photo_key ?? gone.photo_key, now(), actor.name, keep.id)
  // An account that was this person follows to the kept one, unless the kept one already is somebody's.
  if (!sql.exec('SELECT 1 FROM silsilah_access WHERE person_id = ?', keep.id).toArray().length) sql.exec('UPDATE silsilah_access SET person_id = ? WHERE person_id = ?', keep.id, gone.id)
  sql.exec('DELETE FROM silsilah_people WHERE id = ?', gone.id)
  log(sql, actor, 'update', 'person', keep.id, `Menggabungkan ${gone.display_name} ke dalam ${keep.display_name}.`)
  dropUnusedPhoto(sql, gone.photo_key)
  return { person: toPerson(personRow(sql, keep.id)!, false, true), moved, skipped, revision: bump(sql) }
}

// ---- Read-only share links -------------------------------------------------------------------------------------
// An admin makes a link that expires. Anyone with it reads a plain, server-rendered view: relationships, names and
// years of people who have died, the living by name only when the link says so, and no notes, addresses, or photos.
// The token is random and only its hash is kept.

type ShareDbRow = { id: string; label: string; created_at: string; expires_at: string; created_by: string; revoked: number; show_living: number }
const SHARE_COLUMNS = 'id, label, created_at, expires_at, created_by, revoked, show_living'
const toShare = (row: ShareDbRow): Share => ({ id: row.id, label: row.label, createdAt: row.created_at, expiresAt: row.expires_at, createdBy: row.created_by, revoked: row.revoked === 1, showLiving: row.show_living === 1 })

export function createShare(sql: SqlStorage, actor: Actor, label: unknown, days: unknown, tokenHash: string, showLiving?: unknown): Share | SilsilahError {
  if (!actor.admin) return fail(403, MESSAGES.adminOnly)
  if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > SHARE_MAX_DAYS) return fail(400, `Lama berlaku 1 sampai ${SHARE_MAX_DAYS} hari.`)
  if (label !== undefined && (typeof label !== 'string' || label.trim().length > 80)) return fail(400, 'Label paling banyak 80 karakter.')
  if (!/^[0-9a-f]{64}$/.test(tokenHash)) return fail(400, 'Token tidak valid.')
  const id = crypto.randomUUID()
  const stamp = now()
  const row = sql.exec<ShareDbRow>(`INSERT INTO silsilah_shares (id, token_hash, label, created_at, expires_at, created_by, show_living) VALUES (?, ?, ?, ?, ?, ?, ?)
    RETURNING ${SHARE_COLUMNS}`, id, tokenHash, (label as string | undefined)?.trim() ?? '', stamp, new Date(Date.parse(stamp) + days * 86_400_000).toISOString(), actor.name, showLiving === true ? 1 : 0).one()
  log(sql, actor, 'create', 'tree', null, `Membuat tautan baca-saja${row.label ? ` "${row.label}"` : ''}, berlaku ${days} hari.`)
  return toShare(row)
}

export function listShares(sql: SqlStorage, actor: Actor): Share[] | SilsilahError {
  if (!actor.admin) return fail(403, MESSAGES.adminOnly)
  return sql.exec<ShareDbRow>(`SELECT ${SHARE_COLUMNS} FROM silsilah_shares ORDER BY created_at DESC LIMIT 100`).toArray().map(toShare)
}

export function revokeShare(sql: SqlStorage, actor: Actor, id: string): Share | SilsilahError {
  if (!actor.admin) return fail(403, MESSAGES.adminOnly)
  const row = sql.exec<ShareDbRow>(`UPDATE silsilah_shares SET revoked = 1 WHERE id = ? RETURNING ${SHARE_COLUMNS}`, id).toArray()[0]
  if (!row) return fail(404, 'Tautan tidak ditemukan.')
  log(sql, actor, 'delete', 'tree', null, `Mencabut tautan baca-saja${row.label ? ` "${row.label}"` : ''}.`)
  return toShare(row)
}

/** The live share for a token hash, or null (unknown, revoked, or expired: the three look the same to a visitor). */
const liveShare = (sql: SqlStorage, tokenHash: string) =>
  sql.exec<{ expires_at: string; show_living: number }>('SELECT expires_at, show_living FROM silsilah_shares WHERE token_hash = ? AND revoked = 0 AND expires_at > ?', tokenHash, now()).toArray()[0] ?? null

type Shared = { revision: number; people: Map<string, PersonRow>; relationships: RelationshipRow[]; masked?: Map<string, string> }

// A public page reads the whole tree to name the living by their relatives: kept until the next write.
const sharedCache = new WeakMap<SqlStorage, Shared>()

function sharedData(sql: SqlStorage): Shared {
  const current = revision(sql)
  let data = sharedCache.get(sql)
  if (data?.revision !== current) {
    data = {
      revision: current,
      people: new Map(sql.exec<PersonRow>(`SELECT ${PERSON_COLUMNS} FROM silsilah_people ORDER BY created_at, id`).toArray().map((row) => [row.id, row])),
      relationships: sql.exec<RelationshipRow>(`SELECT ${RELATIONSHIP_COLUMNS} FROM silsilah_relationships ORDER BY created_at, id`).toArray(),
    }
    sharedCache.set(sql, data)
  }
  return data
}

const hasDied = (row: PersonRow) => row.is_deceased === 1 || row.death_date !== null

/**
 * What a masked link calls each living person: their tie to someone who has died ("Cucu Karto"), else only what they
 * are. Never built from a living person's name. Equal labels are numbered, so a visitor can follow one person.
 */
function maskedNames(data: Shared): Map<string, string> {
  if (data.masked) return data.masked
  const parents = new Map<string, string[]>()
  const children = new Map<string, string[]>()
  const partners = new Map<string, string[]>()
  const siblings = new Map<string, string[]>()
  const add = (map: Map<string, string[]>, key: string, value: string) => { const list = map.get(key); if (list) list.push(value); else map.set(key, [value]) }
  for (const row of data.relationships) {
    const { from_person_id: from, to_person_id: to } = row
    if (row.kind === 'parent') { add(parents, to, from); add(children, from, to) }
    else if (row.kind === 'sibling') { add(siblings, from, to); add(siblings, to, from) }
    else if (row.subtype === 'partner' || row.subtype === 'spouse') { add(partners, from, to); add(partners, to, from) }
  }
  const died = (ids: string[] | undefined) => (ids ?? []).map((id) => data.people.get(id)!).filter(hasDied)[0]?.display_name
  const label = (row: PersonRow) => {
    const pick = (female: string, male: string, other: string) => (row.gender === 'female' ? female : row.gender === 'male' ? male : other)
    const ties: [string[] | undefined, string][] = [
      [parents.get(row.id), pick('Anak perempuan', 'Anak laki-laki', 'Anak')],
      [partners.get(row.id), pick('Istri', 'Suami', 'Pasangan')],
      [children.get(row.id), pick('Ibu', 'Ayah', 'Orang tua')],
      [[...(siblings.get(row.id) ?? []), ...(parents.get(row.id) ?? []).flatMap((id) => children.get(id) ?? [])].filter((id) => id !== row.id), pick('Saudara perempuan', 'Saudara laki-laki', 'Saudara')],
      [(parents.get(row.id) ?? []).flatMap((id) => parents.get(id) ?? []), pick('Cucu perempuan', 'Cucu laki-laki', 'Cucu')],
    ]
    for (const [ids, word] of ties) {
      const name = died(ids)
      if (name) return `${word} ${name}`
    }
    return pick('Perempuan', 'Laki-laki', 'Anggota keluarga')
  }
  const living = [...data.people.values()].filter((row) => !hasDied(row)).map((row) => [row.id, label(row)] as const)
  const total = new Map<string, number>()
  for (const [, text] of living) total.set(text, (total.get(text) ?? 0) + 1)
  const used = new Map<string, number>()
  data.masked = new Map(living.map(([id, text]) => {
    const n = (used.get(text) ?? 0) + 1
    used.set(text, n)
    return [id, `${text}${total.get(text)! > 1 ? ` ${n}` : ''} · masih hidup`]
  }))
  return data.masked
}

const byText = new Intl.Collator('id-ID', { numeric: true, sensitivity: 'base' })

/** Everything a shared page may say about a tree, through one link. */
function sharedView(sql: SqlStorage, showLiving: boolean) {
  const data = sharedData(sql)
  const masked = showLiving ? new Map<string, string>() : maskedNames(data)
  const name = (row: PersonRow): SharedName => {
    const [born, died] = [row.birth_date?.slice(0, 4), row.death_date?.slice(0, 4)]
    return { id: row.id, name: masked.get(row.id) ?? row.display_name, years: hasDied(row) && (born || died) ? `${born ?? '?'}–${died ?? '?'}` : null }
  }
  // The title is free text: one that names a living person is not shown on a link that hides them.
  const stored = getSetting(sql, 'silsilah.title')
  const lower = stored.toLocaleLowerCase('id-ID')
  const names = masked.size > 0 && [...masked.keys()].some((id) => lower.includes(data.people.get(id)!.display_name.toLocaleLowerCase('id-ID')))
  return { data, masked, name, title: names ? 'Silsilah keluarga' : stored }
}

export function sharedIndex(sql: SqlStorage, tokenHash: string, query: string): SharedIndex | null {
  const share = liveShare(sql, tokenHash)
  if (!share) return null
  const { data, name, title } = sharedView(sql, share.show_living === 1)
  const wanted = query.toLocaleLowerCase('id-ID')
  // Search and order look only at what is shown, so neither can be used to guess a hidden name.
  const matches = [...data.people.values()].map(name).filter((entry) => entry.name.toLocaleLowerCase('id-ID').includes(wanted))
  matches.sort((a, b) => byText.compare(a.name, b.name))
  return { title, total: matches.length, people: matches.slice(0, 200), expiresAt: share.expires_at }
}

export function sharedPerson(sql: SqlStorage, tokenHash: string, id: string): SharedPerson | null {
  const share = liveShare(sql, tokenHash)
  if (!share) return null
  const { data, masked, name, title } = sharedView(sql, share.show_living === 1)
  const row = data.people.get(id)
  if (!row) return null
  const list = (ids: string[]) => [...new Set(ids)].map((other) => data.people.get(other)!)
    // Hidden people come last and in the order of their labels: a birth date would still tell their ages apart.
    .sort((a, b) => {
      const [x, y] = [masked.get(a.id), masked.get(b.id)]
      if (x !== undefined || y !== undefined) return x === undefined ? -1 : y === undefined ? 1 : byText.compare(x, y)
      return Number(a.birth_date === null) - Number(b.birth_date === null) || (a.birth_date ?? '').localeCompare(b.birth_date ?? '') || byText.compare(a.display_name, b.display_name)
    })
    .map(name)
  const other = (link: RelationshipRow) => (link.from_person_id === id ? link.to_person_id : link.from_person_id)
  const mine = data.relationships.filter((link) => link.from_person_id === id || link.to_person_id === id)
  const parents = mine.filter((link) => link.kind === 'parent' && link.to_person_id === id).map(other)
  const partner = (former: boolean) => mine.filter((link) => link.kind === 'partner' && (link.subtype === 'partner' || link.subtype === 'spouse') !== former).map(other)
  const siblings = [
    ...mine.filter((link) => link.kind === 'sibling').map(other),
    ...data.relationships.filter((link) => link.kind === 'parent' && parents.includes(link.from_person_id) && link.to_person_id !== id).map((link) => link.to_person_id),
  ]
  return {
    title, expiresAt: share.expires_at, person: name(row), parents: list(parents),
    children: list(mine.filter((link) => link.kind === 'parent' && link.from_person_id === id).map(other)),
    partners: list(partner(false)), formerPartners: list(partner(true)), siblings: list(siblings),
  }
}
