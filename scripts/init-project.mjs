// `bun run init-project <worker-name> [--class MyAppDb] [--app-name "My App"] [--force]`
// Names a new project after the starter, once, before the first deploy: the Worker name (wrangler.jsonc, package.json),
// the Durable Object class behind the DB binding (wrangler.jsonc and the alias in src/durable-objects.ts), and,
// with --app-name, `appName` in src/project/config.ts (created if missing). The class name defaults to the Worker name in PascalCase + `Db`.
// The class stays `Db` in the source, so merges from main do not conflict (see README "Start a new project").
//
// `bun run init-project --check [--base <ref>]`: only checks that those files agree with each other and, in a project
// (Worker name other than `starter`), that it edits no file from the starter (scripts/lib/core-edits.ts) compared
// with its merge-base with <ref> (default: the starter's ref, see scripts/lib/upstream.ts). Exit code 1 on a problem.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { applyIdentity, defaultClassName, identityProblems, readIdentity, readWorker } from './lib/project-identity.ts'
import { CORE_EDITS_HELP, coreEdits, pluginNames } from './lib/core-edits.ts'
import { isStarterMain, notStarterProblem, starterRef } from './lib/upstream.ts'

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

const git = (...gitArgs) => {
  const result = Bun.spawnSync(['git', ...gitArgs], { cwd: root, stdout: 'pipe', stderr: 'pipe' })
  return { ok: result.exitCode === 0, out: result.stdout.toString(), err: result.stderr.toString().trim() }
}
const remotes = git('remote').out.split('\n').filter(Boolean)

if (args.includes('--check')) {
  const problems = identityProblems(files)
  if (problems.length) fail(`Project identity is inconsistent:\n- ${problems.join('\n- ')}`)
  const { worker, dbClass } = readIdentity(files)
  console.log(`OK: Worker ${worker}, Durable Object class ${dbClass}.`)
  // `main` and branches that change the starter itself keep the Worker name `starter`: they may edit anything.
  if (worker === 'starter') process.exit(0)

  const ref = option('--base') ?? starterRef(remotes, git('rev-parse', '--verify', '--quiet', 'origin/main').ok)
  const refWrangler = git('show', `${ref}:wrangler.jsonc`)
  const notStarter = notStarterProblem(ref, refWrangler.ok ? readWorker(refWrangler.out) : undefined)
  if (notStarter) fail(notStarter)
  const base = git('merge-base', 'HEAD', ref)
  if (!base.ok) fail(`Cannot find where this branch left ${ref}: ${base.err || 'no common commit'}.`)
  const sha = base.out.trim()
  const diff = git('diff', '--name-status', '--no-renames', sha)
  const tree = git('ls-tree', '-r', '--name-only', sha, '--', 'src/features')
  if (!diff.ok || !tree.ok) fail(diff.err || tree.err)
  const edits = coreEdits(diff.out, pluginNames(tree.out))
  if (edits.length) {
    fail(`This project edits ${edits.length} file(s) from the starter (compared with ${ref} at ${sha.slice(0, 7)}, uncommitted changes included):
${edits.map(({ file, change }) => `- ${file} (${change})`).join('\n')}

${CORE_EDITS_HELP}`)
  }
  console.log(`OK: no file from the starter edited (compared with ${ref} at ${sha.slice(0, 7)}).`)
  process.exit(0)
}

const dbClassOption = option('--class')
const appName = option('--app-name')
const force = args.includes('--force')
const [worker, ...rest] = args.filter((arg) => arg !== '--force')
if (!worker || rest.length) fail('Usage: bun run init-project <worker-name> [--class MyAppDb] [--app-name "My App"] [--force]\n       bun run init-project --check')

if (isStarterMain(git('branch', '--show-current').out.trim(), remotes, readIdentity(files).worker) && !force) {
  fail('This is the starter\'s main, which stays the starter (Worker "starter", class Db). Make the project with `bun run new-project` (`--branch` for a usecase/* branch), or pass --force.')
}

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
