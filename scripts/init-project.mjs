// `bun run init-project <worker-name> [--class MyAppDb] [--app-name "My App"] [--force]`
// Names a new project after the starter, once, before the first deploy: the Worker name (wrangler.jsonc, package.json),
// the Durable Object class behind the DB binding (wrangler.jsonc and the alias in src/durable-objects.ts), and,
// with --app-name, `appName` in src/project/config.ts (created if missing). The class name defaults to the Worker name in PascalCase + `Db`.
// The class stays `Db` in the source, so merges from main do not conflict (see README "Start a new project").
//
// `bun run init-project --check`: only checks that those files agree with each other (exit code 1 if not).
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { applyIdentity, defaultClassName, identityProblems, readIdentity } from './lib/project-identity.ts'

const root = resolve(import.meta.dir, '..')
const paths = { wrangler: 'wrangler.jsonc', durableObjects: 'src/durable-objects.ts', packageJson: 'package.json', projectConfig: 'src/project/config.ts' }
const fail = (message) => { console.error(message); process.exit(1) }

// src/project/config.ts is optional: '' when the project has none yet.
const read = (key, path) => readFile(join(root, path), 'utf8').catch((error) => { if (key === 'projectConfig' && error.code === 'ENOENT') return ''; throw error })
const files = Object.fromEntries(await Promise.all(Object.entries(paths).map(async ([key, path]) => [key, await read(key, path)])))

const args = process.argv.slice(2)
const option = (name) => {
  const index = args.indexOf(name)
  if (index === -1) return undefined
  const value = args[index + 1]
  if (value === undefined || value.startsWith('--')) fail(`${name} needs a value.`)
  args.splice(index, 2)
  return value
}

if (args.includes('--check')) {
  const problems = identityProblems(files)
  if (problems.length) fail(`Project identity is inconsistent:\n- ${problems.join('\n- ')}`)
  const { worker, dbClass } = readIdentity(files)
  console.log(`OK: Worker ${worker}, Durable Object class ${dbClass}.`)
  process.exit(0)
}

const dbClassOption = option('--class')
const appName = option('--app-name')
const force = args.includes('--force')
const [worker, ...rest] = args.filter((arg) => arg !== '--force')
if (!worker || rest.length) fail('Usage: bun run init-project <worker-name> [--class MyAppDb] [--app-name "My App"] [--force]\n       bun run init-project --check')

const branch = (await new Response(Bun.spawn(['git', 'branch', '--show-current'], { cwd: root, stdout: 'pipe', stderr: 'ignore' }).stdout).text()).trim()
if (branch === 'main' && !force) fail('This is main, which stays the starter (Worker "starter", class Db). Create the project branch first, or pass --force.')

const current = readIdentity(files)
const dbClass = dbClassOption ?? defaultClassName(worker)
// Renaming a class a deployed Worker already uses needs a `renamed_classes` migration, or the Worker gets an empty database.
if (current.dbClass !== 'Db' && current.dbClass !== dbClass && !force) {
  fail(`The class is already ${current.dbClass}. If this Worker was ever deployed, renaming it to ${dbClass} needs a new migration
({ "tag": "v2", "renamed_classes": [{ "from": "${current.dbClass}", "to": "${dbClass}" }] }) instead of this script.
Never deployed? Pass --force.`)
}

let next
try { next = applyIdentity(files, { worker, dbClass, appName }) } catch (error) { fail(error.message) }

const changed = Object.keys(paths).filter((key) => next[key] !== files[key])
for (const key of changed) {
  await mkdir(dirname(join(root, paths[key])), { recursive: true })
  await writeFile(join(root, paths[key]), next[key])
}

console.log(changed.length ? `Updated ${changed.map((key) => paths[key]).join(', ')}.` : 'Nothing to change.')
console.log(`Worker: ${worker}\nDurable Object class: ${dbClass} (still \`Db\` in the source; exported under this name in src/durable-objects.ts)`)
if (appName === undefined) console.log(`The app name is still '${current.appName ?? 'Starter'}'. Pass --app-name to change it, or set appName in src/project/config.ts.`)
console.log(`Local data now lives in .wrangler/state/v3/do/${worker}-${dbClass}/.`)
