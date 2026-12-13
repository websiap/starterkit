import { describe, expect, it } from 'vitest'

// Every place that finds files per plugin (`import.meta.glob('/src/features/*/...')`) must leave out the plugins a
// project disabled (docs/plugins/SPEC.md, "Disabling a plugin"). A new place is added here only together with a test
// that disables a plugin and checks that its files have no effect.
const KNOWN: Record<string, string> = {
  'src/server/plugins.ts': 'tests/plugins.test.ts (resolvePlugins)',
  'src/index.tsx': 'tests/plugins.test.ts (serverRoutes)',
  'src/app.tsx': 'tests/plugins.test.ts (pageRoutes)',
  'src/admin.tsx': 'tests/plugins.test.ts (pageRoutes)',
  'src/ui/clients.ts': 'tests/plugins.test.ts (navItems, areaLayout, sidebarHeader, focusPage, clientHooks)',
  'src/server/tools.ts': 'tests/tools.test.ts (resolveTools)',
  'src/features/settings/registry.ts': 'src/features/settings/settings-registry.test.ts (disabled plugins)',
}

// Only the starter's code: a project's own plugins and src/project/ are the project's (they cannot edit this file).
// A new starter feature folder is added here.
const STARTER_FEATURES = ['auth', 'backup', 'home', 'list', 'mcp', 'notes', 'settings', 'site']
const all = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/*.test.ts', '!/src/project/**'], { query: '?raw', import: 'default', eager: true })
const sources = Object.fromEntries(Object.entries(all).filter(([path]) => {
  const feature = /^\/src\/features\/([^/]+)\//.exec(path)?.[1]
  return feature === undefined || STARTER_FEATURES.includes(feature)
}))
const PER_PLUGIN_GLOB = /import\.meta\.glob[^(]*\(\s*\[?[^)]*['"]\/src\/features\/\*\//

describe('per-plugin file discovery', () => {
  it('knows the starter feature folders', () => {
    const folders = new Set(Object.keys(all).map(path => /^\/src\/features\/([^/]+)\//.exec(path)?.[1]).filter(Boolean))
    expect(STARTER_FEATURES.filter(name => !folders.has(name))).toEqual([])
  })

  it('happens only where disabled plugins are known to be left out', () => {
    const found = Object.entries(sources).filter(([, text]) => PER_PLUGIN_GLOB.test(text)).map(([path]) => path.slice(1)).sort()
    const unknown = found.filter(path => !(path in KNOWN))
    expect(unknown, `Leave out disabled plugins there, test it, then list the file in KNOWN: ${unknown.join(', ')}`).toEqual([])
    expect(found).toEqual(Object.keys(KNOWN).sort())
  })
})
