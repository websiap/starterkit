// The plugins of this build: every src/features/<name>/plugin.ts, validated and ordered once at import.
// A bad manifest throws here, so the Worker does not start (and `bun run test` fails) instead of misbehaving.
import { PROJECT } from '@/app.config'
import type { Plugin, ProjectConfig } from './plugin'
import { setFilters, type FilterFns } from './filters'

export type ResolvedPlugins = {
  /** Every plugin, in migration order: a plugin comes after those in its `after`, ties by name. */
  all: Plugin[]
  /** `all` without the ones the project disabled. Only these install RPC methods. */
  active: Plugin[]
}

const NAME = /^[a-z][a-z0-9-]*$/
// The starter's numbered names from before plugins existed (`0002_notes`). Kept as they are: databases recorded them.
const LEGACY_MIGRATION = /^\d{4}_[a-z0-9_]+$/
// serverApi rootPaths: one or two path segments each, never under one the starter serves itself (screens, areas, MCP,
// assets), and under `api` only as `api/<x>` outside /api/auth and /api/admin, so an unknown /api path still needs a session.
const ROOT_PATH = /^[a-z0-9][a-z0-9.-]*(\/[a-z0-9][a-z0-9.-]*)?$/
const STARTER_ROOTS = ['app', 'admin', 'login', 'setup', 'signup', 'password', 'recover', 'mcp', 'oauth', '.well-known', 'assets', 'src']

/** Validates and orders plugin modules, keyed by path as `import.meta.glob` returns them. Pure, for tests. */
export function resolvePlugins(modules: Record<string, { default: Plugin }>, config: ProjectConfig = {}): ResolvedPlugins {
  const byName = new Map<string, Plugin>()
  for (const [path, { default: plugin }] of Object.entries(modules)) {
    const folder = /\/features\/([^/]+)\/plugin\.ts$/.exec(path)?.[1]
    if (!plugin || typeof plugin.name !== 'string') throw new Error(`${path}: the default export must be definePlugin({ name, ... }).`)
    if (!NAME.test(plugin.name)) throw new Error(`${path}: plugin name "${plugin.name}" must be lowercase letters, digits, and hyphens.`)
    if (folder !== plugin.name) throw new Error(`${path}: plugin name "${plugin.name}" must match its folder "${folder}".`)
    for (const migration of plugin.migrations ?? []) {
      if (!migration.name.startsWith(`${plugin.name}_`) && !LEGACY_MIGRATION.test(migration.name)) {
        throw new Error(`Plugin ${plugin.name}: migration "${migration.name}" must start with "${plugin.name}_".`)
      }
    }
    const api = plugin.serverApi?.prefix
    if (api !== undefined && (!/^\/api\/[a-z0-9-]+(\/[a-z0-9-]+)*$/.test(api) || /^\/api\/(auth|admin)(\/|$)/.test(api))) {
      throw new Error(`Plugin ${plugin.name}: serverApi prefix "${api}" must be a path inside /api, outside /api/auth and /api/admin.`)
    }
    const cors = plugin.serverApi?.cors
    for (const header of typeof cors === 'object' ? cors.allowHeaders : []) {
      if (!/^[A-Za-z0-9-]+$/.test(header)) throw new Error(`Plugin ${plugin.name}: serverApi cors allowHeaders "${header}" must be a header name.`)
    }
    for (const claim of plugin.serverApi?.rootPaths ?? []) {
      const [first, second] = claim.split('/')
      if (!ROOT_PATH.test(claim) || STARTER_ROOTS.includes(first!) || (first === 'api' && (!second || ['auth', 'admin'].includes(second)))) {
        throw new Error(`Plugin ${plugin.name}: serverApi rootPaths "${claim}" must be one or two lowercase path segments, outside the starter's (${STARTER_ROOTS.join(', ')}), and under api only as api/<x> outside api/auth and api/admin.`)
      }
      const overlaps = (other: string) => other === claim || other.startsWith(claim + '/') || claim.startsWith(other + '/')
      const owner = [...byName.values()].find(other => other.serverApi?.rootPaths?.some(overlaps))
      if (owner) throw new Error(`Plugin ${plugin.name}: serverApi rootPaths "${claim}" overlaps a path claimed by plugin ${owner.name}.`)
    }
    byName.set(plugin.name, plugin)
  }
  for (const plugin of byName.values()) {
    for (const dependency of plugin.after ?? []) {
      if (!byName.has(dependency)) throw new Error(`Plugin ${plugin.name}: "after" names unknown plugin "${dependency}".`)
    }
  }
  for (const name of config.disabled ?? []) {
    if (!byName.has(name)) throw new Error(`src/project/config.ts: "disabled" names unknown plugin "${name}".`)
    if (byName.get(name)!.required) throw new Error(`src/project/config.ts: plugin "${name}" is required and cannot be disabled.`)
  }

  const days = config.sessionDays
  if (days !== undefined && !(Number.isInteger(days) && days >= 1 && days <= 400)) {
    throw new Error(`src/project/config.ts: "sessionDays" must be a whole number from 1 to 400, not ${days}.`)
  }

  // Topological order; among plugins that are ready, the first by name, so the order never depends on file order.
  const all: Plugin[] = []
  const placed = new Set<string>()
  while (all.length < byName.size) {
    const ready = [...byName.values()]
      .filter(plugin => !placed.has(plugin.name) && (plugin.after ?? []).every(dependency => placed.has(dependency)))
      .sort((a, b) => (a.name < b.name ? -1 : 1))[0]
    if (!ready) {
      const stuck = [...byName.keys()].filter(name => !placed.has(name)).sort()
      throw new Error(`Plugins depend on each other in a cycle ("after"): ${stuck.join(', ')}.`)
    }
    all.push(ready)
    placed.add(ready.name)
  }
  const disabled = new Set(config.disabled ?? [])
  const active = all.filter(plugin => !disabled.has(plugin.name))
  const withEmail = active.filter(plugin => plugin.email)
  if (withEmail.length > 1) throw new Error(`Only one plugin may have an email hook: ${withEmail.map(plugin => plugin.name).join(', ')}.`)
  return { all, active }
}

/** The Worker's `email` handler: the one enabled plugin's `email` hook, or none (the Worker then receives no mail). */
export const emailHandlerOf = (active: Plugin[]) => active.find(plugin => plugin.email)?.email

const modules = import.meta.glob<{ default: Plugin }>('/src/features/*/plugin.ts', { eager: true })

/** The plugins of this build. */
export const plugins = resolvePlugins(modules, PROJECT)

// Filters run in plugin order; the project's (src/project/filters.ts, only in a project) last.
const projectFilters = Object.values(import.meta.glob<{ default: FilterFns }>('/src/project/filters.ts', { eager: true }))[0]?.default
setFilters([...plugins.active.map(plugin => plugin.filters ?? {}), ...(projectFilters ? [projectFilters] : [])])
