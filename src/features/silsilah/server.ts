// Runs inside the Db Durable Object. The tree belongs to the family, not to an account: every signed-in account reads
// all of it; writes need edit access (an admin, or a member with `silsilah_access.can_edit`).
// Every update and delete carries the row's `version`. Do not `await` between a check and the write that depends on it.
import type { ListPage } from '@/features/list/contract'
import { getSetting } from '@/features/settings/read'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import {
  conflictMessage, isError, MESSAGES,
  type AccessInfo, type AccessRow, type PersonListRow, type Actor, type Change, type ChangeAction, type ChangeEntity, type ChangesPage, type DeleteResult,
  type PersonDetail, type PersonWrite, type RelationshipWrite, type SilsilahError, type TreeData,
} from './contract'
import { DIRECT_ROLE_DEFAULTS } from './shared/relationshipRoles'
import type { DirectRole, FamilyRelationship, Gender, Person, RelationshipKind, RelationshipSubtype } from './shared/types'
import {
  createsAncestorCycle, parsePersonFields, parseRelationshipChange, parseRelationshipCreate, relationshipEndpoints, relationshipSignature,
  type PersonFields, type RelationshipCreate,
} from './shared/validation'

const HISTORY_LIMIT = 10_000
const PAGE = 50
const RELATIONS_PER_CREATE = 4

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

function log(sql: SqlStorage, actor: Actor, action: ChangeAction, entity: ChangeEntity, entityId: string | null, summary: string): void {
  sql.exec('INSERT INTO silsilah_changes (at, user_id, user_name, action, entity, entity_id, summary) VALUES (?, ?, ?, ?, ?, ?, ?)', now(), actor.id, actor.name, action, entity, entityId, summary)
  sql.exec('DELETE FROM silsilah_changes WHERE id <= (SELECT MAX(id) FROM silsilah_changes) - ?', HISTORY_LIMIT)
}

type ChangeRow = { id: number; at: string; user_id: number | null; user_name: string; action: ChangeAction; entity: ChangeEntity; entity_id: string | null; summary: string }
const toChange = (row: ChangeRow): Change => ({ id: row.id, at: row.at, userId: row.user_id, userName: row.user_name, action: row.action, entity: row.entity, entityId: row.entity_id, summary: row.summary })

export function listChanges(sql: SqlStorage, options: { cursor?: number; userId?: number; action?: string; entityId?: string; limit?: number }): ChangesPage {
  const where: string[] = []
  const params: (string | number)[] = []
  if (options.cursor !== undefined) { where.push('id < ?'); params.push(options.cursor) }
  if (options.userId !== undefined) { where.push('user_id = ?'); params.push(options.userId) }
  if (options.action) { where.push('action = ?'); params.push(options.action) }
  if (options.entityId) { where.push('entity_id = ?'); params.push(options.entityId) }
  const limit = Math.min(Math.max(options.limit ?? PAGE, 1), 200)
  const rows = sql.exec<ChangeRow>(
    `SELECT id, at, user_id, user_name, action, entity, entity_id, summary FROM silsilah_changes ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY id DESC LIMIT ?`,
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

/** Returns the photo key when no person uses it any more (the caller then deletes the stored object), else undefined. */
export function orphanedKey(sql: SqlStorage, key: string | null): string | undefined {
  if (!key) return undefined
  return sql.exec('SELECT 1 FROM silsilah_people WHERE photo_key = ? LIMIT 1', key).toArray().length === 0 ? key : undefined
}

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

function writeRelationship(sql: SqlStorage, actor: Actor, checked: Checked): FamilyRelationship {
  const { ends, create } = checked
  const id = crypto.randomUUID()
  const stamp = now()
  sql.exec(
    `INSERT INTO silsilah_relationships (id, from_person_id, to_person_id, kind, subtype, marriage_date, divorce_date, created_at, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, ends.fromPersonId, ends.toPersonId, ends.kind, ends.subtype, create.marriageDate, create.divorceDate, stamp, stamp, actor.name)
  log(sql, actor, 'create', 'relationship', id, `Menambah hubungan ${checked.text}.`)
  return toRelationship(relationshipRow(sql, id)!)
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
  for (const relation of relations) {
    const input = relation && typeof relation === 'object' && !Array.isArray(relation) ? (relation as Record<string, unknown>) : {}
    const parsed = parseRelationshipCreate({ ...input, personId: input.ofPersonId, relativeId: id })
    if (!parsed.ok) return fail(400, parsed.error)
    const planned = checkRelationship(sql, parsed.value, batch)
    if (isError(planned)) return planned
    plan.push(planned)
  }
  const fields = checked.value
  // The first relation also gives the new person's gender ("father" is male), unless the caller sent one.
  const gender = fields.gender ?? (plan[0] ? DIRECT_ROLE_DEFAULTS[plan[0].create.role].gender : 'unspecified')
  const stamp = now()
  sql.exec(
    `INSERT INTO silsilah_people (id, display_name, gender, birth_date, birth_date_precision, death_date, is_deceased, birth_order, notes,
       address_line, city, province, country, postal_code, created_at, updated_at, updated_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, fields.displayName!, gender, fields.birthDate ?? null, fields.birthDatePrecision ?? 'exact', fields.deathDate ?? null,
    fields.isDeceased ? 1 : 0, fields.birthOrderOverride ?? null, fields.notes ?? '', fields.addressLine ?? '', fields.city ?? '', fields.province ?? '',
    fields.country ?? '', fields.postalCode ?? '', stamp, stamp, actor.name)
  log(sql, actor, 'create', 'person', id, `Menambah ${fields.displayName}.`)
  const created = plan.map((item) => writeRelationship(sql, actor, item))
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
    log(sql, actor, 'update', 'person', id, `Mengubah ${fields.displayName ?? current.display_name}.`)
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
  sql.exec('DELETE FROM silsilah_people WHERE id = ?', id)
  log(sql, actor, 'delete', 'person', id, `Menghapus ${current.display_name}.`)
  return { deleted: true, revision: bump(sql), orphanKey: orphanedKey(sql, current.photo_key) }
}

/** Sets (or, with null, removes) the profile photo. The caller stored the object in R2 first. */
export function setPhoto(sql: SqlStorage, actor: Actor, id: string, key: string | null): PersonWrite | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const current = personRow(sql, id)
  if (!current) return fail(404, MESSAGES.personMissing)
  sql.exec('UPDATE silsilah_people SET photo_key = ?, updated_at = ?, updated_by = ?, version = version + 1 WHERE id = ?', key, now(), actor.name, id)
  log(sql, actor, 'update', 'person', id, key ? `Mengganti foto ${current.display_name}.` : `Menghapus foto ${current.display_name}.`)
  return { person: toPerson(personRow(sql, id)!, false, true), relationships: relationshipsOf(sql, id), revision: bump(sql), orphanKey: orphanedKey(sql, current.photo_key === key ? null : current.photo_key) }
}

// ---- Relationships ---------------------------------------------------------------------------------------------

export function createRelationship(sql: SqlStorage, actor: Actor, body: unknown): RelationshipWrite | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const parsed = parseRelationshipCreate(body)
  if (!parsed.ok) return fail(400, parsed.error)
  const planned = checkRelationship(sql, parsed.value)
  if (isError(planned)) return planned
  return { relationship: writeRelationship(sql, actor, planned), revision: bump(sql) }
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
  log(sql, actor, 'update', 'relationship', id, `Mengubah hubungan ${nameOf(sql, current.from_person_id)} dan ${nameOf(sql, current.to_person_id)}.`)
  return { relationship: toRelationship(relationshipRow(sql, id)!), revision: bump(sql) }
}

export function deleteRelationship(sql: SqlStorage, actor: Actor, id: string, version: unknown): DeleteResult | SilsilahError {
  const denied = requireEditor(sql, actor)
  if (denied) return denied
  const current = relationshipRow(sql, id)
  if (!current) return fail(404, MESSAGES.relationshipMissing)
  if (version !== current.version) return fail(409, conflictMessage(sql.exec<{ updated_by: string | null }>('SELECT updated_by FROM silsilah_relationships WHERE id = ?', id).one().updated_by))
  sql.exec('DELETE FROM silsilah_relationships WHERE id = ?', id)
  log(sql, actor, 'delete', 'relationship', id, `Menghapus hubungan ${nameOf(sql, current.from_person_id)} dan ${nameOf(sql, current.to_person_id)}.`)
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
    ${hide ? `CASE WHEN ${living} THEN NULL ELSE birth_date END` : 'birth_date'} AS birth_date,
    ${hide ? `CASE WHEN ${living} THEN '' ELSE city END` : 'city'} AS city`
  return listPage<PersonListRow>(sql, 'silsilah_people', columns, spec, parseListQuery(new URLSearchParams(search), spec))
}
