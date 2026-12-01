// Build-time constants. A project sets them in src/project/config.ts (see ProjectConfig in src/server/plugin.ts),
// a file `main` does not have, so this file never changes on a project branch.
import type { ProjectConfig } from '@/server/plugin'

const found = import.meta.glob<{ default: ProjectConfig }>('/src/project/config.ts', { eager: true })

/** The project's config, or `{}` when the project has none. */
export const PROJECT: ProjectConfig = Object.values(found)[0]?.default ?? {}

/** Display name. Also the session cookie prefix (lowercased, non-alphanumerics → `_`). */
export const APP_NAME = PROJECT.appName ?? 'Starter'

/** `areas: 'combined'`: /app and /admin read as one app (see ProjectConfig). */
export const COMBINED_AREAS = PROJECT.areas === 'combined'

/** Where "Masuk" and the first admin's setup lead: /admin, or /app when the areas are combined. */
export const ADMIN_HOME = COMBINED_AREAS ? '/app' : '/admin'

/** What accounts sign in with: `username`, or `email` (see ProjectConfig `login`). */
export const LOGIN = PROJECT.login ?? 'username'

/** What a username is called (ProjectConfig `username.label`). */
export const USERNAME_LABEL = PROJECT.username?.label ?? 'Nama pengguna'

/** What the login field is called: `USERNAME_LABEL`, or "Email" when accounts sign in by email. */
export const LOGIN_LABEL = LOGIN === 'email' ? 'Email' : USERNAME_LABEL

/** `LOGIN_LABEL` inside a sentence: its first letter in lower case ("nama pengguna", "nomor WhatsApp"). */
export const LOGIN_WORD = LOGIN_LABEL.charAt(0).toLowerCase() + LOGIN_LABEL.slice(1)

/** What a typed username becomes before it is checked (ProjectConfig `username.normalize`), or undefined. */
export const NORMALIZE_USERNAME = LOGIN === 'email' ? undefined : PROJECT.username?.normalize

/** The shortest new password (ProjectConfig `passwordMinLength`). */
export const PASSWORD_MIN = PROJECT.passwordMinLength ?? 12

/** The account menu's name for a role (ProjectConfig `roleLabels`). */
export const roleLabel = (role: 'admin' | 'member') => PROJECT.roleLabels?.[role] ?? role

/** Where the installed app opens (ProjectConfig `startUrl`). */
export const START_URL = PROJECT.startUrl ?? '/app'
