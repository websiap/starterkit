// Who may do what (docs/ruangtim/SPEC.md, "Access"). Pure: no SQL, imported by server code and by the browser
// (to hide what a person cannot do; the server decides). Every other file asks this one, never compares roles itself.

/** Company roles, from most to least. `owner` is the Super User (exactly one). */
export const COMPANY_ROLES = ['owner', 'admin', 'manager', 'contributor', 'member'] as const
export type CompanyRole = (typeof COMPANY_ROLES)[number]

/** What a room or an item may set for a person: it raises or lowers the three roles below `admin`. */
export const OVERRIDE_ROLES = ['manager', 'contributor', 'member'] as const
export type OverrideRole = (typeof OVERRIDE_ROLES)[number]

export const ROLE_LABELS: Record<CompanyRole, string> = {
  owner: 'Super User',
  admin: 'Administrator',
  manager: 'Manager',
  contributor: 'Kontributor',
  member: 'Anggota',
}

export const isCompanyRole = (value: unknown): value is CompanyRole => COMPANY_ROLES.includes(value as CompanyRole)
export const isOverrideRole = (value: unknown): value is OverrideRole => OVERRIDE_ROLES.includes(value as OverrideRole)

/** The starter's role (`users.role`) that follows a company role: `admin` opens Pengelolaan (/admin). */
export const starterRole = (role: CompanyRole): 'admin' | 'member' => (role === 'owner' || role === 'admin' ? 'admin' : 'member')

/** Whether going from `current` (null: no account yet) to `next` gives somebody an admin account they did not have. */
export const makesAdmin = (current: CompanyRole | null, next: CompanyRole) => starterRole(next) === 'admin' && (current === null || starterRole(current) !== 'admin')

/** Super User and Administrator: full access everywhere, never lowered by an override. */
export const isCompanyAdmin = (role: CompanyRole) => role === 'owner' || role === 'admin'

/**
 * The role that applies to a person in a room, or on one item in it: the innermost override that is set, except
 * that `owner` and `admin` keep their role everywhere.
 */
export function effectiveRole(company: CompanyRole, room?: OverrideRole | null, item?: OverrideRole | null): CompanyRole {
  if (isCompanyAdmin(company)) return company
  return item ?? room ?? company
}

/**
 * Actions of the permission matrix. Company-wide ones (`room.create`, `company.*`, `members.*`) take the company
 * role; the others take the effective role in the room or on the item.
 */
export type Action =
  | 'room.seeAll' // see a room one does not belong to
  | 'room.create'
  | 'room.manage' // rename, configure features, archive
  | 'room.members' // add or remove room members, change their room role
  | 'company.invite' // invite people to the company
  | 'item.create' // cards, posts, events, docs, check-ins
  | 'item.edit' // edit or archive an item (`own`: the person created it)
  | 'card.move' // move a card between lists (`onCard`: the person is a member of the card)
  | 'list.manage' // create, rename, reorder, archive lists
  | 'comment' // comment and cheer
  | 'secret.seeAll' // see secret items one is not on
  | 'report.others' // performance report of other people (managers: in their rooms)
  | 'company.settings' // company settings, backup, the company's API keys
  | 'members.manage' // the Anggota page: roles, deactivate, remove, reset passwords
  | 'company.danger' // delete the company data
  | 'owner.transfer' // hand the Super User role to someone else

export type Facts = { own?: boolean; onCard?: boolean }

const LEADERS: readonly CompanyRole[] = ['owner', 'admin', 'manager']
const ROOM_MANAGERS: readonly CompanyRole[] = ['owner', 'admin', 'manager', 'contributor']

/** Whether `role` may do `action`. `facts` matter only for `item.edit` (`own`) and `card.move` (`onCard`). */
export function can(role: CompanyRole, action: Action, facts: Facts = {}): boolean {
  switch (action) {
    case 'room.seeAll':
    case 'secret.seeAll':
    case 'company.settings':
    case 'members.manage':
      return isCompanyAdmin(role)
    case 'room.create':
    case 'company.invite':
    case 'report.others':
      return LEADERS.includes(role)
    case 'room.manage':
    case 'room.members':
    case 'list.manage':
      return ROOM_MANAGERS.includes(role)
    case 'item.create':
    case 'comment':
      return true
    case 'item.edit':
      return ROOM_MANAGERS.includes(role) || !!facts.own
    case 'card.move':
      return ROOM_MANAGERS.includes(role) || !!facts.onCard
    case 'company.danger':
    case 'owner.transfer':
      return role === 'owner'
  }
}

/**
 * The company roles `actor` may give through an invitation: Super User and Administrator invite with any role but
 * `owner`; a Manager invites Kontributor and Anggota (never a role at or above their own).
 */
export function invitableRoles(actor: CompanyRole): CompanyRole[] {
  if (isCompanyAdmin(actor)) return ['admin', 'manager', 'contributor', 'member']
  if (actor === 'manager') return ['contributor', 'member']
  return []
}

/**
 * Whether `actor` may change `target`'s company role to `next` on Anggota. Nobody changes their own role or makes
 * someone `owner` this way (that is `owner.transfer`), and the Super User's role is changed only by a transfer.
 */
export function canChangeRole(actor: { id: number; role: CompanyRole }, target: { id: number; role: CompanyRole }, next: CompanyRole): boolean {
  if (!can(actor.role, 'members.manage') || actor.id === target.id) return false
  if (target.role === 'owner' || next === 'owner') return false
  return true
}

/** Whether `actor` may deactivate, remove, or reset the password of `target` (never themselves, never the Super User). */
export function canManagePerson(actor: { id: number; role: CompanyRole }, target: { id: number; role: CompanyRole }): boolean {
  return can(actor.role, 'members.manage') && actor.id !== target.id && target.role !== 'owner'
}

/** A room is visible to its members, and to Super User and Administrator. */
export function canSeeRoom(company: CompanyRole, roomMember: boolean): boolean {
  return roomMember || can(company, 'room.seeAll')
}

/**
 * An item is visible to whoever sees its room, unless it is secret: then only to its members (assignees,
 * recipients, participants) and to Super User and Administrator.
 */
export function canSeeItem(company: CompanyRole, roomVisible: boolean, item: { secret: boolean; member: boolean }): boolean {
  if (!roomVisible) return false
  return !item.secret || item.member || can(company, 'secret.seeAll')
}

/** Higher is more: owner 5 … member 1. */
export const roleRank = (role: CompanyRole) => COMPANY_ROLES.length - COMPANY_ROLES.indexOf(role)

/**
 * Whether `actor` (their effective role in the room) may set `target`'s room role to `next` (null: back to their
 * company role). They need `room.members`, never change themselves or a Super User or Administrator (overrides do not
 * apply to them), and never give or take a role above their own.
 */
export function canSetRoomRole(actor: { id: number; role: CompanyRole }, target: { id: number; company: CompanyRole; current: CompanyRole }, next: OverrideRole | null): boolean {
  if (!can(actor.role, 'room.members') || actor.id === target.id || isCompanyAdmin(target.company)) return false
  const ceiling = roleRank(actor.role)
  return roleRank(target.current) <= ceiling && roleRank(next ?? target.company) <= ceiling
}

/**
 * Whether `actor` (their role on the item) may set `target`'s role on one item to `next` (null: back to their room
 * role). The same limits as room roles (`canSetRoomRole`), judged against the role the target would end up with.
 */
export function canSetItemRole(actor: { id: number; role: CompanyRole }, target: { id: number; company: CompanyRole; roomRole: CompanyRole; current: CompanyRole }, next: OverrideRole | null): boolean {
  if (!can(actor.role, 'room.members') || actor.id === target.id || isCompanyAdmin(target.company)) return false
  const ceiling = roleRank(actor.role)
  return roleRank(target.current) <= ceiling && roleRank(next ?? target.roomRole) <= ceiling
}

/** Whether `actor` may take `target` out of a room: anyone may leave; others need `room.members` and a role not above theirs. */
export function canRemoveFromRoom(actor: { id: number; role: CompanyRole }, target: { id: number; current: CompanyRole }): boolean {
  if (actor.id === target.id) return true
  return can(actor.role, 'room.members') && roleRank(target.current) <= roleRank(actor.role)
}
