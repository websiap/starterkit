// Compares docs/keepit/COMPAT.md with what the Karakeep mobile app calls (docs/keepit/SPEC.md, "Keeping up"):
//   bun scripts/keepit-compat.ts [path of a Karakeep checkout]
// It reads procedure names only: the ones the app calls itself, and those behind the names it imports from
// packages/shared-react. Names used only to refresh the app's cache (pathFilter, queryFilter) are not calls.
import { readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const checkout = process.argv[2] ?? join(homedir(), '.opensrc/repos/github.com/karakeep-app/karakeep/main')

const sources = (folder: string) => readdirSync(join(checkout, folder), { recursive: true, encoding: 'utf8' })
  .filter(file => /\.tsx?$/.test(file) && !/node_modules|\.test\./.test(file))
  .map(file => readFileSync(join(checkout, folder, file), 'utf8'))

const CALL = /\b\w+\s*\.\s*([a-zA-Z]+)\s*\.\s*([a-zA-Z]+)\s*\.\s*(?:queryOptions|mutationOptions|infiniteQueryOptions|query|mutate)\s*\(/g
const callsIn = (code: string) => [...code.matchAll(CALL)].map(([, router, procedure]) => `${router}.${procedure}`)

// Every top-level declaration of shared-react by name, with its code up to the next one.
const shared = new Map<string, string>()
for (const code of sources('packages/shared-react')) {
  for (const part of code.split(/^(?=(?:export )?(?:default )?(?:async )?(?:function|const) \w)/m)) {
    const name = /^(?:export )?(?:default )?(?:async )?(?:function|const) (\w+)/.exec(part)?.[1]
    if (name) shared.set(name, `${shared.get(name) ?? ''}\n${part}`)
  }
}

const app = sources('apps/mobile')
const called = new Set(app.flatMap(callsIn))
const queue = app.flatMap(code => [...code.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@karakeep\/shared-react/g)]
  .flatMap(([, names]) => names!.split(',').map(name => name.trim().replace(/^type /, '').split(/\s+as\s+/)[0]!)))
const seen = new Set<string>()
for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
  const code = shared.get(name)
  if (!code || seen.has(name)) continue
  seen.add(name)
  for (const procedure of callsIn(code)) called.add(procedure)
  queue.push(...code.match(/\w+/g)!.filter(word => shared.has(word)))
}

const table = readFileSync(new URL('../docs/keepit/COMPAT.md', import.meta.url), 'utf8')
const listed = new Set([...table.matchAll(/^\| `(\w+\.\w+)` \|/gm)].map(([, name]) => name!))
const version = /version: ["']([\d.]+)["']/.exec(readFileSync(join(checkout, 'apps/mobile/app.config.js'), 'utf8'))?.[1]

const missing = [...called].filter(name => !listed.has(name)).sort()
const extra = [...listed].filter(name => !called.has(name)).sort()
console.log(`Karakeep app ${version ?? '(unknown version)'}: ${called.size} procedures called, ${listed.size} in COMPAT.md.`)
if (missing.length) console.log(`Called by the app, not in COMPAT.md:\n  ${missing.join('\n  ')}`)
if (extra.length) console.log(`In COMPAT.md, not called by the app:\n  ${extra.join('\n  ')}`)
if (called.size === 0 || missing.length || extra.length) process.exit(1)
console.log('No difference.')
