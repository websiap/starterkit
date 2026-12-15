// The rule that keeps merging the starter painless: a project (a `usecase/*` branch or its own repository) never
// edits a file that comes from the starter, apart from a few shared files every project must change. It adds its own
// files instead (src/project/, its own plugins in src/features/<name>/). Pure: git output in, problems out. Used by
// scripts/init-project.mjs --check and tests/core-edits.test.ts.

/** Files from `main` a project may change. Each has a reason it cannot live elsewhere. */
export const SHARED_FILES = new Set([
  'wrangler.jsonc', // the Worker name, bindings, and migrations
  'package.json', // the name, and a project's own dependencies
  'bun.lock',
  'README.md', // the project's own description
  'src/durable-objects.ts', // the class alias, and a project's other Durable Object classes
  '.dev.vars.example', // a project's own secrets (read by scripts/setup-dev-vars.mjs)
  'public/favicon.ico', // browsers ask for /favicon.ico whatever the page links
  '.gitignore', // a project's own private folders (deploy credentials, imports), added at the end
])

export type CoreEdit = { file: string; change: 'modified' | 'deleted' | 'added inside a starter plugin' }

/**
 * The starter's files a project changed. `nameStatus` is `git diff --name-status --no-renames <base>`
 * (the working tree against the merge-base with the starter's main); `starterPlugins` the plugin folders the starter has at that base.
 * A file the project added is its own, except inside a starter plugin's folder: that changes the plugin.
 */
export function coreEdits(nameStatus: string, starterPlugins: Set<string>): CoreEdit[] {
  const edits: CoreEdit[] = []
  for (const line of nameStatus.split('\n')) {
    if (!line.trim()) continue
    const [status = '', file = ''] = line.split('\t')
    if (SHARED_FILES.has(file)) continue
    const plugin = /^src\/features\/([^/]+)\//.exec(file)?.[1]
    if (status.startsWith('A')) {
      if (plugin && starterPlugins.has(plugin)) edits.push({ file, change: 'added inside a starter plugin' })
    } else if (status.startsWith('D')) edits.push({ file, change: 'deleted' })
    else edits.push({ file, change: 'modified' })
  }
  return edits.sort((a, b) => a.file.localeCompare(b.file))
}

/** `git ls-tree --name-only <base> src/features/` output → the plugin folders that have a plugin.ts. */
export function pluginNames(lsTree: string): Set<string> {
  return new Set(lsTree.split('\n').map(line => /^src\/features\/([^/]+)\/plugin\.ts$/.exec(line.trim())?.[1]).filter((name): name is string => !!name))
}

export const CORE_EDITS_HELP = `A project changes the starter without editing its files:
- src/project/: config.ts (app name, disabled plugins, sidebar), settings.overrides.ts, filters.ts, client.tsx,
  head.tsx (theme, favicon), public.tsx (public header, footer, 404), testing.ts, env.d.ts (the project's bindings and secrets).
- Its own plugin in src/features/<name>/ for routes, pages, tables, and RPC. To replace a starter page, disable
  the starter plugin that serves it (home for /, /app, /admin) and serve the page from the project's plugin.
- When none of these fits, add a filter or slot on the starter's main (old behaviour as its default), then bun run sync-upstream.
Allowed to differ from the starter: ${[...SHARED_FILES].join(', ')}.`
