import type { ListPage } from '@/features/list/contract'
import { navLabel, roleLabel, you } from '@/app.config'
import { t } from '@/locale'

export type AuthRole = 'admin' | 'member'

export type AuthUser = {
  id: number
  username: string
  display_name?: string
  avatar_url?: string
  email?: string
  has_password?: boolean
  role: AuthRole
  must_change_password: boolean
  active: boolean
  created_at: string
  /** Added by an admin with a Google email (`email`) and not signed in yet. Only in the users list and the answer to adding it. */
  google_waiting?: true
}

export type AuthError = { error: string; status: number; code?: 'registration_closed' }
/** `setupCode` is only present, and true, during setup when the first admin needs the Worker's `SETUP_CODE`. */
export type AuthStatus = { setup: boolean; user: AuthUser | null; setupCode?: true }
/** What `Db.authStatus` answers: `renew` when the session is due for a longer life (ProjectConfig `sessionDays`). Only for the Worker. */
export type SessionStatus = AuthStatus & { renew?: true }
export type AuthSessionResult = { user: AuthUser; token: string } | AuthError
export type AuthMutationResult = { success: true } | AuthError
export type AuthUserResult = { user: AuthUser } | AuthError
export type AuthUsersResult = ListPage<AuthUser> | AuthError
export type UserStats = { total: number; admins: number; inactive: number; mustChange: number }
export type AuthStatsResult = UserStats | AuthError
/** Why an admin who only signs in with Google cannot confirm a change with a password, and how to get one. */
export const NO_OWN_PASSWORD = you('Akun Anda belum punya kata sandi. Minta {admin} lain memasangnya di halaman {users}, atau minta pemilik akun Cloudflare aplikasi ini membuka pemulihan admin.', 'Akunmu belum punya kata sandi. Minta {admin} lain memasangnya di halaman {users}, atau minta pemilik akun Cloudflare aplikasi ini membuka pemulihan admin.', { admin: roleLabel('admin'), users: navLabel('/admin/users', t('Pengguna')) })
/** What somebody types to delete their own account (ProjectConfig `deleteOwnAccount`). */
export const DELETE_WORD = t('HAPUS')
/** `id` is the account the page showed: signing in as somebody else in another tab must not change whose account goes. */
export type DeleteAccountInput = { id: number; confirm: string; password?: string }
export type DeleteAccountResult = { success: true; id: number } | AuthError
/** `current_password`: the acting admin's own, for a new admin (setting `auth.confirmAdminChanges`). */
export type CreateUserInput = { username: string; password: string; role: AuthRole; display_name?: string; current_password?: string }
/** A member added by its Google email, in Google-only mode: the first Google login with that address takes the account over. */
export type CreateGoogleUserInput = { google_email: string; display_name?: string }
/** `current_password`: the acting admin's own, for a new password of an admin account or a new admin (setting `auth.confirmAdminChanges`). */
export type UpdateUserInput = { display_name?: string; role?: AuthRole; active?: boolean; password?: string; current_password?: string }
