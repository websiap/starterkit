// Rules shared by the server (authoritative) and the pages (same check before sending).
// Written for this project after HERITG's `domain.ts` and `docs/DATA_FORMAT.md` section 9; no Hono, React, or database imports.
import { DIRECT_ROLE_DEFAULTS, isPartnerRole } from './relationshipRoles'
import type { DirectRole, Gender, Person, RelationshipKind, RelationshipSubtype } from './types'

export const LIMITS = { name: 200, address: 200, notes: 20_000, birthOrder: Number.MAX_SAFE_INTEGER } as const

export const GENDERS: readonly Gender[] = ['female', 'male', 'unspecified']
export const PRECISIONS = ['exact', 'month', 'year'] as const
export const KINDS: readonly RelationshipKind[] = ['parent', 'partner', 'sibling']

export const SUBTYPES: Readonly<Record<RelationshipKind, readonly RelationshipSubtype[]>> = {
  parent: ['biologicalParent', 'adoptiveParent', 'fosterParent', 'guardian', 'stepParent'],
  partner: ['partner', 'spouse', 'formerPartner', 'formerSpouse'],
  sibling: ['sibling', 'halfSibling', 'adoptiveSibling', 'fosterSibling', 'stepSibling'],
}

export const FORMER_SUBTYPES: readonly RelationshipSubtype[] = ['formerPartner', 'formerSpouse']

/** `yyyy-MM-dd` that is a real calendar date. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

export const isSubtypeOf = (kind: RelationshipKind, subtype: unknown): subtype is RelationshipSubtype =>
  (SUBTYPES[kind] as readonly unknown[]).includes(subtype)

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string }
const fail = (error: string): { ok: false; error: string } => ({ ok: false, error })

export const isBirthOrder = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 && value <= LIMITS.birthOrder

/** The fields of a person that a caller may set. `null` clears an optional field in an update. */
export type PersonFields = {
  displayName: string
  gender: Gender
  birthDate: string | null
  birthDatePrecision: Person['birthDatePrecision']
  deathDate: string | null
  isDeceased: boolean
  birthOrderOverride: number | null
  notes: string
  addressLine: string
  city: string
  province: string
  country: string
  postalCode: string
}

const TEXT_FIELDS = ['addressLine', 'city', 'province', 'country', 'postalCode'] as const

/**
 * Checks untrusted person fields. `partial` (updates) accepts any subset; otherwise only `displayName` is required and
 * the rest take their defaults. Life dates are checked together with `current` (the stored values) on an update.
 */
export function parsePersonFields(
  value: unknown,
  options: { partial: boolean; current?: Pick<PersonFields, 'birthDate' | 'deathDate'> } = { partial: false },
): Checked<Partial<PersonFields>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('Data orang tidak valid.')
  const input = value as Record<string, unknown>
  const out: Partial<PersonFields> = {}

  if (input.displayName !== undefined || !options.partial) {
    if (typeof input.displayName !== 'string' || !input.displayName.trim()) return fail('Isi nama.')
    const name = input.displayName.trim()
    if (name.length > LIMITS.name) return fail(`Nama paling banyak ${LIMITS.name} karakter.`)
    out.displayName = name
  }
  if (input.gender !== undefined) {
    if (!GENDERS.includes(input.gender as Gender)) return fail('Jenis kelamin tidak valid.')
    out.gender = input.gender as Gender
  }
  if (input.birthDatePrecision !== undefined) {
    if (!(PRECISIONS as readonly unknown[]).includes(input.birthDatePrecision)) return fail('Ketelitian tanggal lahir tidak valid.')
    out.birthDatePrecision = input.birthDatePrecision as Person['birthDatePrecision']
  }
  for (const key of ['birthDate', 'deathDate'] as const) {
    const date = input[key]
    if (date === undefined) continue
    if (date !== null && date !== '' && !isCalendarDate(date)) return fail(key === 'birthDate' ? 'Tanggal lahir tidak valid.' : 'Tanggal wafat tidak valid.')
    out[key] = date === '' ? null : (date as string | null)
  }
  if (input.isDeceased !== undefined) {
    if (typeof input.isDeceased !== 'boolean') return fail('Status hidup atau wafat tidak valid.')
    out.isDeceased = input.isDeceased
  }
  if (input.birthOrderOverride !== undefined) {
    if (input.birthOrderOverride !== null && !isBirthOrder(input.birthOrderOverride)) return fail('Urutan lahir harus bilangan bulat positif.')
    out.birthOrderOverride = input.birthOrderOverride as number | null
  }
  if (input.notes !== undefined) {
    if (typeof input.notes !== 'string') return fail('Catatan tidak valid.')
    if (input.notes.trim().length > LIMITS.notes) return fail(`Catatan paling banyak ${LIMITS.notes} karakter.`)
    out.notes = input.notes.trim()
  }
  for (const key of TEXT_FIELDS) {
    const text = input[key]
    if (text === undefined) continue
    if (typeof text !== 'string') return fail('Alamat tidak valid.')
    if (text.trim().length > LIMITS.address) return fail(`Setiap bagian alamat paling banyak ${LIMITS.address} karakter.`)
    out[key] = text.trim()
  }

  const birth = 'birthDate' in out ? out.birthDate : options.current?.birthDate
  const death = 'deathDate' in out ? out.deathDate : options.current?.deathDate
  if (birth && death && death < birth) return fail('Tanggal wafat tidak boleh sebelum tanggal lahir.')
  // A date of death means the person is deceased, whatever the flag says.
  if (death) out.isDeceased = true
  return { ok: true, value: out }
}

/** The two person ids of a relationship made from `role` ("relative is the `role` of person"), and its kind and subtype. */
export function relationshipEndpoints(personId: string, relativeId: string, role: DirectRole) {
  const defaults = DIRECT_ROLE_DEFAULTS[role]
  if (defaults.kind === 'parent' && defaults.relativeIsParent) return { fromPersonId: relativeId, toPersonId: personId, ...defaults }
  if (defaults.kind === 'parent') return { fromPersonId: personId, toPersonId: relativeId, ...defaults }
  const [fromPersonId, toPersonId] = [personId, relativeId].sort()
  return { fromPersonId, toPersonId, ...defaults }
}

/** Two relationships are the same when their signatures are equal: `parent` has a direction, the other kinds do not. */
export function relationshipSignature(kind: RelationshipKind, fromPersonId: string, toPersonId: string): string {
  const ends = kind === 'parent' ? [fromPersonId, toPersonId] : [fromPersonId, toPersonId].sort()
  return `${kind}|${ends[0]}|${ends[1]}`
}

export type RelationshipDates = { marriageDate: string | null; divorceDate: string | null }

/** Marriage and divorce dates: partners only; a divorce only on a former partner or spouse, not before the marriage. */
export function checkRelationshipDates(kind: RelationshipKind, subtype: RelationshipSubtype, marriageDate: unknown, divorceDate: unknown): Checked<RelationshipDates> {
  const marriage = marriageDate === undefined || marriageDate === '' ? null : marriageDate
  const divorce = divorceDate === undefined || divorceDate === '' ? null : divorceDate
  if ((marriage !== null && !isCalendarDate(marriage)) || (divorce !== null && !isCalendarDate(divorce))) return fail('Tanggal hubungan tidak valid.')
  if (kind !== 'partner') return marriage === null && divorce === null ? { ok: true, value: { marriageDate: null, divorceDate: null } } : fail('Hanya pasangan yang punya tanggal pernikahan atau perceraian.')
  if (divorce !== null && !FORMER_SUBTYPES.includes(subtype)) return fail('Tanggal perceraian hanya untuk mantan pasangan atau mantan suami/istri.')
  if (marriage !== null && divorce !== null && divorce < marriage) return fail('Tanggal perceraian tidak boleh sebelum tanggal pernikahan.')
  return { ok: true, value: { marriageDate: marriage as string | null, divorceDate: divorce as string | null } }
}

export type RelationshipCreate = { personId: string; relativeId: string; role: DirectRole; marriageDate: string | null; divorceDate: string | null }

/** Checks an untrusted "add relationship" request: person, relative, a role, optional dates (partner roles only). */
export function parseRelationshipCreate(value: unknown): Checked<RelationshipCreate> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('Data hubungan tidak valid.')
  const input = value as Record<string, unknown>
  const { personId, relativeId, role } = input
  if (typeof personId !== 'string' || !personId || typeof relativeId !== 'string' || !relativeId) return fail('Pilih dua orang.')
  if (personId === relativeId) return fail('Seseorang tidak bisa berhubungan dengan dirinya sendiri.')
  if (typeof role !== 'string' || !Object.hasOwn(DIRECT_ROLE_DEFAULTS, role)) return fail('Jenis hubungan tidak valid.')
  const defaults = DIRECT_ROLE_DEFAULTS[role as DirectRole]
  const dates = checkRelationshipDates(defaults.kind, defaults.subtype, isPartnerRole(role as DirectRole) ? input.marriageDate : undefined, isPartnerRole(role as DirectRole) ? input.divorceDate : undefined)
  if (!dates.ok) return dates
  return { ok: true, value: { personId, relativeId, role: role as DirectRole, ...dates.value } }
}

export type RelationshipChange = { subtype?: RelationshipSubtype; marriageDate?: string | null; divorceDate?: string | null }

/** Checks an untrusted relationship update against the stored kind; dates not sent keep their stored values. */
export function parseRelationshipChange(value: unknown, current: { kind: RelationshipKind; subtype: RelationshipSubtype; marriageDate: string | null; divorceDate: string | null }): Checked<Required<RelationshipChange>> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fail('Data hubungan tidak valid.')
  const input = value as Record<string, unknown>
  const subtype = input.subtype === undefined ? current.subtype : input.subtype
  if (!isSubtypeOf(current.kind, subtype)) return fail('Jenis hubungan tidak cocok.')
  const marriage = input.marriageDate === undefined ? current.marriageDate : input.marriageDate
  let divorce = input.divorceDate === undefined ? current.divorceDate : input.divorceDate
  // Becoming a current partner or spouse again drops a stored divorce date unless the caller sets it.
  if (input.divorceDate === undefined && !FORMER_SUBTYPES.includes(subtype)) divorce = null
  const dates = checkRelationshipDates(current.kind, subtype, marriage, divorce)
  if (!dates.ok) return dates
  return { ok: true, value: { subtype, ...dates.value } }
}

/**
 * Would a biological-parent link from `parentId` to `childId` make someone their own ancestor?
 * `parentsOf` lists a person's biological parents. True when `parentId` is `childId` or one of the child's descendants.
 */
export function createsAncestorCycle(parentId: string, childId: string, parentsOf: (personId: string) => readonly string[]): boolean {
  if (parentId === childId) return true
  const seen = new Set<string>()
  const queue = [parentId]
  while (queue.length) {
    const id = queue.pop()!
    if (id === childId) return true
    if (seen.has(id)) continue
    seen.add(id)
    queue.push(...parentsOf(id))
  }
  return false
}
