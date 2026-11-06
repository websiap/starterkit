import type { ListPage } from '@/features/list/contract'

export type AuthRole = 'admin' | 'member'

export type AuthUser = {
  id: number
  username: string
  role: AuthRole
  must_change_password: boolean
  active: boolean
  created_at: string
}

export type AuthError = { error: string; status: number }
export type AuthStatus = { setup: boolean; user: AuthUser | null }
export type AuthSessionResult = { user: AuthUser; token: string } | AuthError
export type AuthMutationResult = { success: true } | AuthError
export type AuthUserResult = { user: AuthUser } | AuthError
export type AuthUsersResult = ListPage<AuthUser> | AuthError
export type UserStats = { total: number; admins: number; inactive: number; mustChange: number }
export type AuthStatsResult = UserStats | AuthError
export type CreateUserInput = { username: string; password: string; role: AuthRole }
export type UpdateUserInput = { role?: AuthRole; active?: boolean; password?: string }
