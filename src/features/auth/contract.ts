export type AuthRole = 'admin' | 'editor'

export type AuthUser = {
  id: number
  username: string
  role: AuthRole
  must_change_password: boolean
  active: boolean
}

export type AuthError = { error: string; status: number }
export type AuthStatus = { setup: boolean; user: AuthUser | null }
export type AuthSessionResult = { user: AuthUser; token: string } | AuthError
export type AuthMutationResult = { success: true } | AuthError
export type AuthUserResult = { user: AuthUser } | AuthError
export type AuthUsersResult = { users: AuthUser[] } | AuthError
export type CreateUserInput = { username: string; password: string; role: AuthRole }
export type UpdateUserInput = { role?: AuthRole; active?: boolean; password?: string }
