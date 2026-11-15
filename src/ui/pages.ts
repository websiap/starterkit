// The SPA pages and sidebar entries of each area, collected from the plugins. Browser code: it never imports a
// plugin.ts (those pull in server code); it knows which plugins are off from src/project/config.ts.
import type { ComponentType } from 'react'
import type { LucideIcon } from 'lucide-react'
import type { RouteObject } from 'react-router-dom'
import type { ProjectConfig } from '@/server/plugin'
import Missing from '@/ui/Missing'

export type AreaName = 'app' | 'admin'

/** One sidebar entry, from a plugin's `nav.ts`: `export default [{ area, path, label, icon, order }] satisfies NavEntry[]`. */
export type NavEntry = { area: AreaName; path: string; label: string; icon: LucideIcon; order: number }
export type NavItem = { path: string; label: string; icon: LucideIcon }

const pluginOf = (file: string) => /^\/src\/features\/([^/]+)\//.exec(file)?.[1] ?? ''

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
export function navItems(area: AreaName, modules: Record<string, { default: NavEntry[] }>, project: ProjectConfig): NavItem[] {
  const disabled = new Set(project.disabled ?? [])
  const { hide = [], rename = {}, order = [] } = project.nav ?? {}
  const rank = (path: string) => (order.includes(path) ? order.indexOf(path) : order.length)
  return Object.entries(modules)
    .filter(([file]) => !disabled.has(pluginOf(file)))
    .flatMap(([, module]) => module.default)
    .filter(entry => entry.area === area && !hide.includes(entry.path))
    .sort((a, b) => rank(a.path) - rank(b.path) || a.order - b.order || a.label.localeCompare(b.label))
    .map(({ path, label, icon }) => ({ path, label: rename[path] ?? label, icon }))
}
