import { describe, expect, it } from 'vitest'
import { can, canChangeRole, canManagePerson, canSeeItem, canSeeRoom, COMPANY_ROLES, effectiveRole, invitableRoles, starterRole, type Action, type CompanyRole } from './access'

// The permission matrix of docs/ruangtim/SPEC.md ("Access"), row by row: which roles may do each action.
const MATRIX: [Action, CompanyRole[]][] = [
  ['room.seeAll', ['owner', 'admin']],
  ['room.create', ['owner', 'admin', 'manager']],
  ['room.manage', ['owner', 'admin', 'manager', 'contributor']],
  ['room.members', ['owner', 'admin', 'manager', 'contributor']],
  ['company.invite', ['owner', 'admin', 'manager']],
  ['item.create', ['owner', 'admin', 'manager', 'contributor', 'member']],
  ['item.edit', ['owner', 'admin', 'manager', 'contributor']],
  ['card.move', ['owner', 'admin', 'manager', 'contributor']],
  ['list.manage', ['owner', 'admin', 'manager', 'contributor']],
  ['comment', ['owner', 'admin', 'manager', 'contributor', 'member']],
  ['secret.seeAll', ['owner', 'admin']],
  ['report.others', ['owner', 'admin', 'manager']],
  ['company.settings', ['owner', 'admin']],
  ['members.manage', ['owner', 'admin']],
  ['company.danger', ['owner']],
  ['owner.transfer', ['owner']],
]

describe('can', () => {
  for (const [action, allowed] of MATRIX) {
    it(`${action}: ${allowed.join(', ')}`, () => {
      for (const role of COMPANY_ROLES) expect(can(role, action), `${role} ${action}`).toBe(allowed.includes(role))
    })
  }

  it('lets a member edit their own item and move cards they are on, nothing more', () => {
    expect(can('member', 'item.edit', { own: true })).toBe(true)
    expect(can('member', 'item.edit', { own: false })).toBe(false)
    expect(can('member', 'card.move', { onCard: true })).toBe(true)
    expect(can('member', 'card.move', { onCard: false })).toBe(false)
    // Facts never matter for other actions.
    expect(can('member', 'list.manage', { own: true, onCard: true })).toBe(false)
  })
})

describe('effectiveRole', () => {
  it('takes the innermost override that is set', () => {
    expect(effectiveRole('member')).toBe('member')
    expect(effectiveRole('member', 'manager')).toBe('manager')
    expect(effectiveRole('member', 'manager', 'contributor')).toBe('contributor')
    expect(effectiveRole('manager', null, 'member')).toBe('member')
    expect(effectiveRole('contributor', 'member', null)).toBe('member')
  })

  it('never lowers Super User or Administrator', () => {
    expect(effectiveRole('owner', 'member', 'member')).toBe('owner')
    expect(effectiveRole('admin', 'member')).toBe('admin')
    expect(effectiveRole('admin', null, 'contributor')).toBe('admin')
  })

  it('gives a raised member the powers of the raised role in that room only', () => {
    const inRoom = effectiveRole('member', 'contributor')
    expect(can(inRoom, 'list.manage')).toBe(true)
    expect(can(effectiveRole('member'), 'list.manage')).toBe(false)
  })
})

describe('starterRole', () => {
  it('opens Pengelolaan to Super User and Administrator only', () => {
    expect(COMPANY_ROLES.map(starterRole)).toEqual(['admin', 'admin', 'member', 'member', 'member'])
  })
})

describe('invitations and people', () => {
  it('limits the roles each person may invite with', () => {
    expect(invitableRoles('owner')).toEqual(['admin', 'manager', 'contributor', 'member'])
    expect(invitableRoles('admin')).toEqual(['admin', 'manager', 'contributor', 'member'])
    expect(invitableRoles('manager')).toEqual(['contributor', 'member'])
    expect(invitableRoles('contributor')).toEqual([])
    expect(invitableRoles('member')).toEqual([])
  })

  const owner = { id: 1, role: 'owner' as const }
  const admin = { id: 2, role: 'admin' as const }
  const manager = { id: 3, role: 'manager' as const }
  const member = { id: 4, role: 'member' as const }

  it('lets Super User and Administrator change roles, except their own, the Super User, and to Super User', () => {
    expect(canChangeRole(owner, member, 'manager')).toBe(true)
    expect(canChangeRole(admin, manager, 'admin')).toBe(true)
    expect(canChangeRole(admin, owner, 'member')).toBe(false)
    expect(canChangeRole(owner, member, 'owner')).toBe(false)
    expect(canChangeRole(admin, admin, 'member')).toBe(false)
    expect(canChangeRole(manager, member, 'contributor')).toBe(false)
  })

  it('protects the Super User and oneself from deactivation, removal, and password resets', () => {
    expect(canManagePerson(owner, admin)).toBe(true)
    expect(canManagePerson(admin, member)).toBe(true)
    expect(canManagePerson(admin, owner)).toBe(false)
    expect(canManagePerson(owner, owner)).toBe(false)
    expect(canManagePerson(manager, member)).toBe(false)
  })
})

describe('visibility', () => {
  it('shows a room to its members and to Super User and Administrator', () => {
    for (const role of COMPANY_ROLES) {
      expect(canSeeRoom(role, true)).toBe(true)
      expect(canSeeRoom(role, false)).toBe(role === 'owner' || role === 'admin')
    }
  })

  it('shows a secret item only to its members and to Super User and Administrator', () => {
    for (const role of COMPANY_ROLES) {
      expect(canSeeItem(role, true, { secret: false, member: false })).toBe(true)
      expect(canSeeItem(role, true, { secret: true, member: true })).toBe(true)
      expect(canSeeItem(role, true, { secret: true, member: false })).toBe(role === 'owner' || role === 'admin')
      expect(canSeeItem(role, false, { secret: false, member: true })).toBe(false)
    }
  })
})

describe('room roles', () => {
  it('lets a person give room roles up to their own, never to themselves or to Pengelolaan', async () => {
    const { canSetRoomRole, canRemoveFromRoom } = await import('./access')
    const contributor = { id: 1, role: 'contributor' as const }
    expect(canSetRoomRole(contributor, { id: 2, company: 'member', current: 'member' }, 'contributor')).toBe(true)
    expect(canSetRoomRole(contributor, { id: 2, company: 'member', current: 'member' }, 'manager')).toBe(false)
    expect(canSetRoomRole(contributor, { id: 2, company: 'manager', current: 'manager' }, 'member')).toBe(false)
    expect(canSetRoomRole(contributor, { id: 2, company: 'manager', current: 'member' }, null)).toBe(false)
    expect(canSetRoomRole(contributor, { id: 1, company: 'contributor', current: 'contributor' }, 'member')).toBe(false)
    expect(canSetRoomRole({ id: 1, role: 'owner' }, { id: 2, company: 'admin', current: 'admin' }, 'member')).toBe(false)
    expect(canSetRoomRole({ id: 1, role: 'member' }, { id: 2, company: 'member', current: 'member' }, 'member')).toBe(false)
    expect(canRemoveFromRoom({ id: 1, role: 'member' }, { id: 1, current: 'member' })).toBe(true)
    expect(canRemoveFromRoom({ id: 1, role: 'member' }, { id: 2, current: 'member' })).toBe(false)
    expect(canRemoveFromRoom({ id: 1, role: 'manager' }, { id: 2, current: 'admin' })).toBe(false)
    expect(canRemoveFromRoom({ id: 1, role: 'admin' }, { id: 2, current: 'owner' })).toBe(false)
  })
})
