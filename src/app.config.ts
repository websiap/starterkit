// Build-time constants. A project sets them in src/project/config.ts (see ProjectConfig in src/server/plugin.ts),
// a file `main` does not have, so this file never changes on a project branch.
import type { ProjectConfig } from '@/server/plugin'
import { LOCALE, t } from '@/locale'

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
export const USERNAME_LABEL = PROJECT.username?.label ?? t('Nama pengguna')

/** What the login field is called: `USERNAME_LABEL`, or "Email" when accounts sign in by email. */
export const LOGIN_LABEL = LOGIN === 'email' ? 'Email' : USERNAME_LABEL

/** `LOGIN_LABEL` inside a sentence: its first letter in lower case ("nama pengguna", "nomor WhatsApp"). */
export const LOGIN_WORD = LOGIN_LABEL.charAt(0).toLowerCase() + LOGIN_LABEL.slice(1)

/** What a typed username becomes before it is checked (ProjectConfig `username.normalize`), or undefined. */
export const NORMALIZE_USERNAME = LOGIN === 'email' ? undefined : PROJECT.username?.normalize

/** The shortest new password (ProjectConfig `passwordMinLength`). */
export const PASSWORD_MIN = PROJECT.passwordMinLength ?? 12

/** How many digits the PIN of an account with `role` has (ProjectConfig `memberPin`), or undefined: it has a password. A function, so tests can set the option. */
export const pinOf = (role: 'admin' | 'member' | undefined) => role === 'member' ? PROJECT.memberPin : undefined

/** How many days a session lasts (ProjectConfig `sessionDays`). A function, so tests can set the option. */
export const sessionDays = () => PROJECT.sessionDays ?? 7

/** What an account with `role` signs in with, inside a sentence: "kata sandi", or "PIN" (ProjectConfig `memberPin`). */
export const secretWord = (role: 'admin' | 'member' | undefined) => pinOf(role) ? 'PIN' : t('kata sandi')

/** `secretWord` at the start of a label: "Kata sandi" or "PIN". */
export const secretLabel = (role: 'admin' | 'member' | undefined) => pinOf(role) ? 'PIN' : t('Kata sandi')

/** A role's name in the account menu and inside a sentence: "admin", or the project's (ProjectConfig `roleLabels`). */
export const roleLabel = (role: 'admin' | 'member') => PROJECT.roleLabels?.[role] ?? (role === 'admin' ? t('admin') : t('member'))

/** `roleLabel` standing alone (a badge, an option): "Admin", or the project's name as written. */
export const roleTitle = (role: 'admin' | 'member') => PROJECT.roleLabels?.[role] ?? (role === 'admin' ? t('Admin') : t('Member'))

/** A sidebar entry's name as shown in the menu: the project's `nav.rename` for `path`, else `fallback`. */
export const navLabel = (path: string, fallback: string) => PROJECT.nav?.rename?.[path] ?? fallback

/** Where the installed app opens (ProjectConfig `startUrl`). */
export const START_URL = PROJECT.startUrl ?? '/app'

/** `anda` or `kamu`, by how the project addresses people (ProjectConfig `address`): always `anda` outside Indonesian. Pure, for tests. */
export const addressed = (address: ProjectConfig['address'], anda: string, kamu: string, locale = LOCALE) => address === 'kamu' && locale === 'id-ID' ? kamu : anda

/**
 * `t` for a sentence that speaks to the person, in the project's form of address: `you('akun Anda', 'akunmu')`. Give whole
 * sentences, not endings (`' Anda'`, `'mu'`): a catalog translates the first one only.
 */
export const you = (anda: string, kamu: string, vars?: Record<string, string | number>) => t(addressed(PROJECT.address, anda, kamu), vars)

/** Whether an admin can add a member by Google email in Google-only mode: on the starter's users page, not on one a project puts in its place. */
export const ADDS_BY_GOOGLE = !PROJECT.replace?.['/admin/users'] && !PROJECT.replace?.['/api/admin/users']

/** Whether login and signup link back to the site (ProjectConfig `siteLink`). */
export const SITE_LINK = PROJECT.siteLink ?? true

type AuthScreenText = { setup: { title: string; intro: string; submit: string }; forgotPassword: string }

/** The starter's auth screen text with the project's `authScreens` over it. Pure, for tests. */
export function authScreenText(custom: ProjectConfig['authScreens'], starter: AuthScreenText): AuthScreenText {
  return {
    setup: {
      title: custom?.setup?.title ?? starter.setup.title,
      intro: custom?.setup?.intro ?? starter.setup.intro,
      submit: custom?.setup?.submit ?? starter.setup.submit,
    },
    forgotPassword: custom?.forgotPassword ?? starter.forgotPassword,
  }
}
