export const ORG_ROLES = ['admin', 'builder', 'user', 'guest'] as const
export type OrgRole = (typeof ORG_ROLES)[number]

export const ORG_ROLE_LABELS: Record<OrgRole, string> = {
  admin: 'Admin',
  builder: 'Builder',
  user: 'User',
  guest: 'Guest',
}

export type OrgMembership = {
  userId: number
  orgRole: OrgRole
  groupIds: number[]
}

export type OrgMember = {
  id: number
  username: string
  displayName: string
  email: string
  starterRole: 'admin' | 'member'
  orgRole: OrgRole
  active: boolean
  groupIds: number[]
}

export type OrgGroup = {
  id: number
  name: string
  description: string
  memberIds: number[]
  createdAt: number
}

export type GroupInput = {
  name: string
  description: string
  memberIds: number[]
}

export function isOrgRole(value: unknown): value is OrgRole {
  return typeof value === 'string' && (ORG_ROLES as readonly string[]).includes(value)
}

export function parseOrgRole(body: unknown): OrgRole | null {
  if (!body || typeof body !== 'object') return null
  const role = (body as Record<string, unknown>).orgRole
  return isOrgRole(role) ? role : null
}

export function parseGroupInput(body: unknown): GroupInput | null {
  if (!body || typeof body !== 'object') return null
  const data = body as Record<string, unknown>
  const name = typeof data.name === 'string' ? data.name.trim() : ''
  const description = typeof data.description === 'string' ? data.description.trim() : ''
  if (!name || name.length > 80 || description.length > 300) return null
  const rawMembers = Array.isArray(data.memberIds) ? data.memberIds : []
  const memberIds = [...new Set(rawMembers.filter((id): id is number => typeof id === 'number' && Number.isInteger(id) && id > 0))]
  return { name, description, memberIds }
}

export function parsePositiveId(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null
  const id = Number(raw)
  return Number.isSafeInteger(id) && id > 0 ? id : null
}
