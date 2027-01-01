// The SPA pages and sidebar entries of each area, collected from the plugins. Browser code: it never imports a
// plugin.ts (those pull in server code); it knows which plugins are off from src/project/config.ts.
import type { ComponentType, ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { RouteObject } from 'react-router-dom'
import type { ProjectConfig } from '@/server/plugin'
import type { AuthUser } from '@/features/auth/contract'
import Missing from '@/ui/Missing'
import { t } from '@/locale'

export type AreaName = 'app' | 'admin'

/**
 * One sidebar entry of a plugin. `group` is the heading it sits under (Penjualan, Laporan); entries without one go
 * under "Menu" (in combined areas the /admin ones under "Pengelolaan"). `visible` hides the entry from users it
 * returns false for (a page only a plugin's own role may use); it hides the entry only, the page checks access itself.
 */
export type NavEntry = {
  area: AreaName; path: string; label: string; icon: LucideIcon; order: number; group?: string
  /** The label on a button of the phone's bottom bar (`mobileNav`), when `label` is too long there ("Verifikasi" for "Verifikasi transfer"). Dropped when the project renames the entry. */
  shortLabel?: string
  visible?: (user: AuthUser) => boolean
  /**
   * The link the entry opens and is highlighted on, worked out for the signed-in user on every render: the page of the
   * workspace being worked in (`/app/shop/3/orders`). `path` stays the entry's name in the project's `nav` options and
   * `mobileNav`, and is the link while no user is known.
   */
  href?: (user: AuthUser) => string
}
/** `href` is where the entry links (its `href(user)`, else `path`); `path` names it. */
export type NavItem = { path: string; href: string; label: string; icon: LucideIcon; group?: string; shortLabel?: string }
/** A palette entry: opens `href` (inside the SPA when it is a page of the area) or calls `run`. */
export type Command = {
  id: string
  area: AreaName
  label: string
  /** Heading in the palette (default "Perintah"). */
  group?: string
  /** Other words that find it ("invoice" for "Faktur baru"). */
  keywords?: string[]
  /** `shift+i`, `mod+j` (mod is ⌘ on a Mac, Ctrl elsewhere), `alt+n`. */
  shortcut?: string
  icon?: LucideIcon
  /** Only for users with this role. */
  role?: string
  href?: string
  run?: () => void
}
/** A record found by a client's `search`. */
export type SearchResult = { id: string; label: string; description?: string; group: string; href: string; icon?: LucideIcon }
/** A page outside the SPA (a public guide, say), listed under "Bantuan" in an area's sidebar and opened in a new tab. */
export type NavLink = { area: AreaName; href: string; label: string; icon: LucideIcon }

/**
 * A plugin's browser side, in `src/features/<name>/client.ts(x)` (the project's in `src/project/client.tsx`):
 * its sidebar entries, components for the right end of an area's top bar, and hooks into the SPA's start, session
 * check, and logout. Everything runs in order: plugins by name, then the project. Never import `plugin.ts` or
 * `server.ts` from it.
 */
export type ClientPlugin = {
  nav?: NavEntry[]
  /**
   * Entries of the command palette (Ctrl/⌘+K) beside the sidebar pages, which it lists by itself: "Faktur baru",
   * say. A `shortcut` (`shift+i`) also runs it from anywhere in the area; two commands of an area cannot share one.
   */
  commands?: Command[]
  /** Records the palette finds as the user types (documents by number, contacts). Called debounced; keep it fast. */
  search?: (query: string, area: AreaName) => Promise<SearchResult[]>
  header?: Partial<Record<AreaName, ComponentType>>
  /**
   * Whether the signed-in user sees the sidebar entry at `path`, any plugin's and the starter's included (an entry's
   * own `visible` speaks for that entry only): for staff permissions, beside `adminAccess` in plugin.ts. Every client
   * that has it must agree. It hides the entry from the sidebar, the phone's bar, and the command palette; the page's
   * API checks access itself. Called on render, after `session`.
   */
  navVisible?: (user: AuthUser, path: string) => boolean
  /**
   * An entry of the account menu, above "Tema" ("Pasang aplikasi", say). `menu`: render a `DropdownMenuItem`; `drawer`
   * (the phone's "Lainnya", `mobileNav`): render a button with `className`. It may render nothing. It unmounts when the
   * menu closes, so it shows what follows a click outside itself (a toast, a page).
   */
  account?: ComponentType<AccountItemProps>
  links?: NavLink[]
  /**
   * A note on the admin Backup page, after the download form: what the file leaves out and how to keep it (files in
   * R2, say). It renders its own block (an `Alert role="note"`); notes show in client order.
   * It takes the place of the starter's default note for an app with an R2 bucket.
   */
  backupNote?: ComponentType
  /**
   * Replaces an area's sidebar layout (a bottom navigation, a full-screen app). One enabled client at most per area.
   * The session check and its redirects still run first; the layout renders `outlet` where the area's pages go.
   */
  layout?: Partial<Record<AreaName, ComponentType<AreaLayoutProps>>>
  /**
   * Replaces the top of an area's sidebar (the brand link), for a workspace switcher (the organization or outlet the user
   * works in). It receives the starter's brand link to keep or wrap. One enabled client at most per area; combined
   * areas use the `app` one on every page.
   */
  sidebarHeader?: Partial<Record<AreaName, ComponentType<SidebarHeaderProps>>>
  /**
   * Pages for one task at a time (a cashier's screen), by path: while one is open the sidebar shows folded (the user
   * may still open it; their own choice comes back on leaving) and the top bar keeps only the `header` slots, without
   * the breadcrumb and the search button (the palette's shortcut still works). Combined areas use `app`.
   */
  focus?: Partial<Record<AreaName, (pathname: string) => boolean>>
  /** Runs once when an area's SPA starts, before its first page loads (register a service worker, say). */
  start?: (area: AreaName) => void
  /** After `/api/auth/me` answered, before the redirects: the signed-in user, or null. Not called offline. */
  session?: (user: AuthUser | null, area: AreaName) => void | Promise<void>
  /**
   * When `/api/auth/me` cannot be reached (a network error, not an error response): a user to go on with offline,
   * or null to show the load error. The first user returned wins.
   */
  offlineUser?: (area: AreaName) => AuthUser | null | Promise<AuthUser | null>
  /**
   * Wraps logout: return `next()` to go on (true once signed out; it throws when the server refuses), or false to
   * stay signed in (the user cancelled). Work after `next()` resolves true runs before the page leaves for /login.
   */
  logout?: (user: AuthUser, next: () => Promise<boolean>) => Promise<boolean>
  /**
   * The name of the signed-in user's role in the account menu and on the profile, for a plugin that keeps its own roles
   * ("Kasir" or "Wali" for two member accounts, say). Called on render, after `session`; null leaves it to the next
   * client, then to ProjectConfig `roleLabels`.
   */
  roleLabel?: (user: AuthUser) => string | null
}
export type AccountItemProps = { variant: 'menu' } | { variant: 'drawer'; className: string }
export const defineClient = (client: ClientPlugin) => client
type ClientModules = Record<string, { default: ClientPlugin }>

const pluginOf = (file: string) => /^\/src\/features\/([^/]+)\//.exec(file)?.[1] ?? ''
/** Enabled plugins' client modules, by plugin name, then the project's (`src/project/...`). */
const enabledClients = (modules: ClientModules, project: ProjectConfig) => {
  const disabled = new Set(project.disabled ?? [])
  const isProject = (file: string) => file.startsWith('/src/project/')
  return Object.entries(modules)
    .filter(([file]) => !disabled.has(pluginOf(file)))
    .sort(([a], [b]) => Number(isProject(a)) - Number(isProject(b)) || a.localeCompare(b))
    .map(([, module]) => module.default)
}

/**
 * Pages of one area from files `src/features/<name>/routes/<area>/**\/*.tsx` (default export: the page).
 * `index` is the folder's own path, `[id]` a parameter. A path in ProjectConfig `replace` comes only from the plugin it
 * names. Every area ends with a 404 page. Throws on two files for one path. Pure, for tests.
 */
export function pageRoutes(area: AreaName, modules: Record<string, { default: ComponentType }>, project: ProjectConfig): RouteObject[] {
  const disabled = new Set(project.disabled ?? [])
  const replace = project.replace ?? {}
  const files = new Map<string, string>()
  const routes: RouteObject[] = []
  for (const [file, module] of Object.entries(modules)) {
    if (disabled.has(pluginOf(file))) continue
    const rest = new RegExp(`/routes/${area}/(.+)\\.tsx$`).exec(file)?.[1]
    if (!rest) throw new Error(`${file}: not a page of /${area}.`)
    const path = `/${area}/${rest}`.replace(/\/index$/, '').replace(/\[(\w+)\]/g, ':$1')
    if (replace[path] !== undefined && replace[path] !== pluginOf(file)) continue
    const other = files.get(path)
    if (other) throw new Error(`${path} is served by both ${other} and ${file}. Disable one of the plugins.`)
    files.set(path, file)
    routes.push({ path, Component: module.default })
  }
  return [...routes, { path: `/${area}/*`, Component: Missing, handle: { notFound: true } }]
}

/** True when any matched route is the area's catch-all 404 route. Pure, for tests. */
export function isNotFoundRoute(matches: readonly { handle?: unknown }[]): boolean {
  return matches.some((match) => typeof match.handle === 'object' && match.handle !== null && 'notFound' in match.handle && Boolean((match.handle as { notFound?: unknown }).notFound))
}

/** The nav item whose path is the longest prefix of `pathname`, or undefined on profile and 404 pages. Pure, for tests. */
export function currentNavItem(pathname: string, groups: readonly NavGroup[], notFound = false): NavItem | undefined {
  if (notFound || pathname === '/admin/profile' || pathname === '/app/profile') return undefined
  return groups.flatMap(group => group.items)
    .filter((item) => pathname === item.href || pathname.startsWith(item.href + '/'))
    .sort((a, b) => b.href.length - a.href.length)[0]
}

/**
 * The route for the other area's pages, which are in the other bundle: `LoadPage` loads the document again once the
 * router has put the address in the URL. None when the document itself was opened there (`opened`, its first path): the
 * server answered that address with this bundle (a service worker's cached shell, say), and would again without end.
 * Pure, for tests.
 */
export function otherAreaRoutes(area: AreaName, opened: string, LoadPage: ComponentType): RouteObject[] {
  const other = area === 'app' ? '/admin' : '/app'
  return opened === other || opened.startsWith(other + '/') ? [] : [{ path: `${other}/*`, Component: LoadPage }]
}

/**
 * Sidebar entries of one area: enabled plugins' entries, without `nav.hide` and (given `user`) without those whose
 * `visible` or a client's `navVisible` refuses the user, labels from `nav.rename`, groups from `nav.group`, ordered by `nav.order` (paths listed there come first, in that
 * order), then by each entry's `order`. Pure, for tests.
 */
export function navItems(area: AreaName, modules: ClientModules, project: ProjectConfig, user?: AuthUser): NavItem[] {
  const { hide = [], rename = {}, group: regroup = {}, order = [] } = project.nav ?? {}
  const rank = (path: string) => (order.includes(path) ? order.indexOf(path) : order.length)
  const clients = enabledClients(modules, project)
  return clients
    .flatMap(client => client.nav ?? [])
    .filter(entry => entry.area === area && !hide.includes(entry.path)
      && (!user || ((entry.visible?.(user) ?? true) && clients.every(client => client.navVisible?.(user, entry.path) ?? true))))
    .sort((a, b) => rank(a.path) - rank(b.path) || a.order - b.order || a.label.localeCompare(b.label))
    .map(({ path, href: live, label, icon, group: own, shortLabel }) => {
      const group = regroup[path] ?? own
      const short = rename[path] === undefined ? shortLabel : undefined
      const href = live && user ? live(user) : path
      return { path, href, label: rename[path] ?? label, icon, ...(group ? { group } : {}), ...(short ? { shortLabel: short } : {}) }
    })
}

export type NavGroup = { label: string; items: NavItem[] }

/** What an area's own layout (`layout` in a client) receives. */
export type AreaLayoutProps = {
  user: AuthUser
  /** The sidebar groups the default layout would show (navGroups), and its "Bantuan" links. */
  groups: NavGroup[]
  links: NavLink[]
  /** Logs out through the clients' `logout` hooks, then leaves for /login. False when a hook kept the user signed in; throws when the server refuses. */
  logout: () => Promise<boolean>
  /** The current page of the area. */
  outlet: ReactNode
}

/** What a client's `sidebarHeader` receives: the signed-in user and the starter's brand link (logo or name, linking home). */
export type SidebarHeaderProps = { user: AuthUser; brand: ReactNode }

/** The component that replaces the top of an area's sidebar, or null for the brand link. Throws when two enabled clients set one. Pure, for tests. */
export function sidebarHeader(area: AreaName, modules: ClientModules, project: ProjectConfig): ComponentType<SidebarHeaderProps> | null {
  const name: AreaName = project.areas === 'combined' ? 'app' : area
  const found = enabledClients(modules, project).flatMap(client => client.sidebarHeader?.[name] ?? [])
  if (found.length > 1) throw new Error(`Two clients replace the sidebar header of /${name}. Disable one of the plugins.`)
  return found[0] ?? null
}

/** True when an enabled client marks `pathname` as a focus page (`focus` in its client.ts). Pure, for tests. */
export function focusPage(area: AreaName, pathname: string, modules: ClientModules, project: ProjectConfig): boolean {
  const name: AreaName = project.areas === 'combined' ? 'app' : area
  return enabledClients(modules, project).some(client => client.focus?.[name]?.(pathname) ?? false)
}

/** The layout that replaces an area's sidebar layout, or null for the default. Throws when two enabled clients set one. Pure, for tests. */
export function areaLayout(area: AreaName, modules: ClientModules, project: ProjectConfig): ComponentType<AreaLayoutProps> | null {
  const layouts = enabledClients(modules, project).flatMap(client => client.layout?.[area] ?? [])
  if (layouts.length > 1) throw new Error(`Two clients replace the layout of /${area}. Disable one of the plugins.`)
  return layouts[0] ?? null
}

/**
 * Splits an area's navigation for the bottom bar of a phone (`mobileNav` in ProjectConfig): the entries named in
 * `primary` that the user sees become buttons, in the order of `primary`; every other entry goes in the drawer under its
 * group. A group left empty is dropped. Pure, for tests.
 */
export function mobileNavSplit(groups: NavGroup[], primary: readonly string[]): { tabs: NavItem[]; more: NavGroup[] } {
  const items = groups.flatMap((group) => group.items)
  const tabs = primary.flatMap((path) => items.find((item) => item.path === path) ?? [])
  const taken = new Set(tabs.map((item) => item.path))
  const more = groups.map((group) => ({ label: group.label, items: group.items.filter((item) => !taken.has(item.path)) })).filter((group) => group.items.length > 0)
  return { tabs, more }
}

/**
 * The sidebar of an area for `user` (their role, and each entry's `visible`). Separate areas: the area's entries. Combined areas
 * (`project.areas`), on every page: the /app entries, then for admins the /admin entries. Each entry sits under its
 * `group`; one without a group under "Menu" (an /admin entry in combined areas under "Pengelolaan"). Groups come in
 * the order of their first entry, and two groups with the same label are one. An empty group is left out. Pure, for
 * tests.
 */
export function navGroups(area: AreaName, user: AuthUser, modules: ClientModules, project: ProjectConfig): NavGroup[] {
  const lists: [NavItem[], string][] = project.areas === 'combined'
    ? [[navItems('app', modules, project, user), t('Menu')], ...(user.role === 'admin' ? [[navItems('admin', modules, project, user), t('Pengelolaan')] as [NavItem[], string]] : [])]
    : [[navItems(area, modules, project, user), t('Menu')]]
  const groups = new Map<string, NavItem[]>()
  for (const [items, fallback] of lists) {
    for (const item of items) {
      const label = item.group ?? fallback
      groups.set(label, [...(groups.get(label) ?? []), item])
    }
  }
  return [...groups].map(([label, items]) => ({ label, items }))
}

/**
 * The account menu's link to the other area: none when the areas are combined, or when `nav.hide` names its path (a
 * project whose admins have nothing to do in /app). Pure, for tests.
 */
export function areaLink<T extends { href: string }>(link: T | null | undefined, project: ProjectConfig): T | null {
  return !link || project.areas === 'combined' || project.nav?.hide?.includes(link.href) ? null : link
}

/** The components for the right end of an area's top bar. Pure, for tests. */
export function headerSlots(area: AreaName, modules: ClientModules, project: ProjectConfig): ComponentType[] {
  // Combined areas: the /app components on every page, then the /admin ones on admin pages (each once).
  const areas: AreaName[] = project.areas === 'combined' && area === 'admin' ? ['app', 'admin'] : [area]
  return [...new Set(areas.flatMap(name => enabledClients(modules, project).flatMap(client => client.header?.[name] ?? [])))]
}

/**
 * The "Bantuan" links of an area's sidebar, in client order. With combined areas every page shows the /app links,
 * and admins also the /admin ones (each href once). Pure, for tests.
 */
export function navLinks(area: AreaName, role: string, modules: ClientModules, project: ProjectConfig): NavLink[] {
  const areas: AreaName[] = project.areas === 'combined' ? (role === 'admin' ? ['app', 'admin'] : ['app']) : [area]
  const links = enabledClients(modules, project).flatMap(client => client.links ?? []).filter(link => areas.includes(link.area))
  return links.filter((link, index) => links.findIndex(other => other.href === link.href) === index)
}

/** The enabled clients, in hook order (plugins by name, then the project). */
export const clientHooks = (modules: ClientModules, project: ProjectConfig): ClientPlugin[] => enabledClients(modules, project)

/** The first client `roleLabel` that names `user`'s role, else `fallback` (ProjectConfig `roleLabels`). Pure, for tests. */
export const accountRoleLabel = (clients: readonly ClientPlugin[], user: AuthUser, fallback: string): string => {
  for (const client of clients) {
    const label = client.roleLabel?.(user)
    if (label) return label
  }
  return fallback
}

/**
 * Logs `user` out through every client's `logout` wrapper, the first outermost, around `signOut`. True once signed
 * out, false when a wrapper kept the user signed in. Pure, for tests.
 */
export function logoutThrough(clients: readonly ClientPlugin[], user: AuthUser, signOut: () => Promise<void>): Promise<boolean> {
  const wrappers = clients.flatMap(client => client.logout ? [client.logout] : [])
  const from = (index: number): Promise<boolean> => index === wrappers.length ? signOut().then(() => true) : wrappers[index]!(user, () => from(index + 1))
  return from(0)
}
