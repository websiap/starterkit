// The SPA pages and sidebar entries of each area, collected from the plugins. Browser code: it never imports a
// plugin.ts (those pull in server code); it knows which plugins are off from src/project/config.ts.
import type { ComponentType } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { RouteObject } from 'react-router-dom'
import type { ProjectConfig } from '@/server/plugin'
import Missing from '@/ui/Missing'

export type AreaName = 'app' | 'admin'

/** One sidebar entry of a plugin. */
export type NavEntry = { area: AreaName; path: string; label: string; icon: LucideIcon; order: number }
export type NavItem = { path: string; label: string; icon: LucideIcon }

/**
 * A plugin's browser side, in `src/features/<name>/client.ts(x)` (the project's in `src/project/client.tsx`):
 * its sidebar entries, and components for the right end of an area's top bar (filled in order: plugins by name,
 * then the project). Never import `plugin.ts` or `server.ts` from it.
 */
export type ClientPlugin = { nav?: NavEntry[]; header?: Partial<Record<AreaName, ComponentType>> }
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
 * `index` is the folder's own path, `[id]` a parameter. Every area ends with a 404 page. Throws on two files
 * for one path. Pure, for tests.
 */
export function pageRoutes(area: AreaName, modules: Record<string, { default: ComponentType }>, project: ProjectConfig): RouteObject[] {
  const disabled = new Set(project.disabled ?? [])
  const files = new Map<string, string>()
  const routes: RouteObject[] = []
  for (const [file, module] of Object.entries(modules)) {
    if (disabled.has(pluginOf(file))) continue
    const rest = new RegExp(`/routes/${area}/(.+)\\.tsx$`).exec(file)?.[1]
    if (!rest) throw new Error(`${file}: not a page of /${area}.`)
    const path = `/${area}/${rest}`.replace(/\/index$/, '').replace(/\[(\w+)\]/g, ':$1')
    const other = files.get(path)
    if (other) throw new Error(`${path} is served by both ${other} and ${file}. Disable one of the plugins.`)
    files.set(path, file)
    routes.push({ path, Component: module.default })
  }
  return [...routes, { path: `/${area}/*`, Component: Missing }]
}

/**
 * Sidebar entries of one area: enabled plugins' entries, without `nav.hide`, labels from `nav.rename`, ordered by
 * `nav.order` (paths listed there come first, in that order), then by each entry's `order`. Pure, for tests.
 */
export function navItems(area: AreaName, modules: ClientModules, project: ProjectConfig): NavItem[] {
  const { hide = [], rename = {}, order = [] } = project.nav ?? {}
  const rank = (path: string) => (order.includes(path) ? order.indexOf(path) : order.length)
  return enabledClients(modules, project)
    .flatMap(client => client.nav ?? [])
    .filter(entry => entry.area === area && !hide.includes(entry.path))
    .sort((a, b) => rank(a.path) - rank(b.path) || a.order - b.order || a.label.localeCompare(b.label))
    .map(({ path, label, icon }) => ({ path, label: rename[path] ?? label, icon }))
}

export type NavGroup = { label: string; items: NavItem[] }

/**
 * The sidebar of an area for a user with `role`. Separate areas: the area's entries under "Menu". Combined areas
 * (`project.areas`), on every page: the /app entries under "Menu", then for admins the /admin entries under
 * "Pengelolaan". An empty group is left out. Pure, for tests.
 */
export function navGroups(area: AreaName, role: string, modules: ClientModules, project: ProjectConfig): NavGroup[] {
  const groups = project.areas === 'combined'
    ? [{ label: 'Menu', items: navItems('app', modules, project) }, ...(role === 'admin' ? [{ label: 'Pengelolaan', items: navItems('admin', modules, project) }] : [])]
    : [{ label: 'Menu', items: navItems(area, modules, project) }]
  return groups.filter(group => group.items.length > 0)
}

/** The components for the right end of an area's top bar. Pure, for tests. */
export function headerSlots(area: AreaName, modules: ClientModules, project: ProjectConfig): ComponentType[] {
  // Combined areas: the /app components on every page, then the /admin ones on admin pages (each once).
  const areas: AreaName[] = project.areas === 'combined' && area === 'admin' ? ['app', 'admin'] : [area]
  return [...new Set(areas.flatMap(name => enabledClients(modules, project).flatMap(client => client.header?.[name] ?? [])))]
}
