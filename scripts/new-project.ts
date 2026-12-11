// `bun run new-project <folder> <worker-name> [--app-name "My App"] [--origin <url>] [--from <starter>]`
// Starts a project in its own repository, next to the starter (docs/decisions/0003-projects-in-their-own-repositories.md):
//
//   1. clone the starter's `main` into <folder> (which must not exist), its remote named `upstream`;
//   2. `bun install`, then `init-project <worker-name> [--app-name]` names the Worker and its Durable Object class;
//   3. copy templates/project (scripts/lib/templates.ts) into AGENTS.project.md and docs/<worker-name>/;
//   4. `init-project --check`, `check`, and `test`; then the first commit on `main`;
//   5. with --origin: add the project's own remote as `origin` and push `main` to it.
//
// --from names the starter to clone (a URL or a path); by default, the URL of the remote this checkout takes the
// starter from (`upstream`, else `origin`). Later merges from it: `bun run sync-upstream`.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { isWorkerName } from './lib/project-identity'
import { fillTemplate, TEMPLATE_ROOT, templateTarget, type TemplateValues } from './lib/templates'
import { remoteOf, starterRef } from './lib/upstream'

const USAGE = 'Usage: bun run new-project <folder> <worker-name> [--app-name "My App"] [--origin <url>] [--from <starter>]'

function fail(message: string): never {
  console.error(message)
  process.exit(1)
}

/** Runs a command, its output shown; stops the script when it fails. */
function run(cwd: string, command: string, ...args: string[]) {
  console.log(`\n$ ${[command, ...args].join(' ')}`)
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' })
  if (result.status !== 0) fail(`\`${[command, ...args].join(' ')}\` failed in ${cwd}. Fix it there and finish the steps left by hand (scripts/new-project.ts lists them).`)
}

/** Runs git quietly and returns its output, or undefined when it fails. */
function git(cwd: string, ...args: string[]): string | undefined {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' })
  return result.status === 0 ? result.stdout.trim() : undefined
}

const args = process.argv.slice(2)
function option(name: string): string | undefined {
  const index = args.indexOf(name)
  if (index === -1) return undefined
  const value = args[index + 1]
  if (value === undefined || value.startsWith('--')) fail(`${name} needs a value.\n${USAGE}`)
  args.splice(index, 2)
  return value
}

const appName = option('--app-name')
const origin = option('--origin')
const from = option('--from') ?? defaultStarter()
const [folder, worker, ...rest] = args
if (!folder || !worker || rest.length || [folder, worker].some((arg) => arg.startsWith('-'))) fail(USAGE)
if (!isWorkerName(worker)) fail(`"${worker}" is not a valid Worker name: lowercase letters, digits, and dashes (not at either end), at most 63 characters.`)
if (worker === 'starter') fail('The Worker name `starter` is the starter\'s own: pick the project\'s name.')
const target = resolve(folder)
if (existsSync(target)) fail(`${target} already exists: pick a new folder.`)

/** The URL of the remote this checkout takes the starter from. */
function defaultStarter(): string {
  const here = resolve(import.meta.dirname, '..')
  const remotes = (git(here, 'remote') ?? '').split('\n').filter(Boolean)
  const remote = remoteOf(starterRef(remotes, git(here, 'rev-parse', '--verify', '--quiet', 'origin/main') !== undefined), remotes)
  const url = remote && git(here, 'remote', 'get-url', remote)
  return url || fail('This checkout has no `upstream` or `origin` remote to clone the starter from: pass --from <url>.')
}

/** Every file under a folder, as paths relative to it. */
function filesIn(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort()
}

// 1. The clone. The starter's `main` (not whatever branch its HEAD names) becomes the project's `main`: it is the ref
// `init-project --check` and `sync-upstream` compare with and merge, as `upstream/main`.
run(process.cwd(), 'git', 'clone', '--origin', 'upstream', '--branch', 'main', from, target)

// 2. Dependencies and names.
run(target, 'bun', 'install')
run(target, 'bun', 'run', 'init-project', worker, ...(appName ? ['--app-name', appName] : []))

// 3. The documents, from the clone's own templates (they match the starter it cloned).
const values: TemplateValues = { project: worker, appName: appName ?? worker, date: new Date().toLocaleDateString('sv-SE') }
const templates = join(target, TEMPLATE_ROOT)
const written: string[] = []
for (const path of filesIn(templates)) {
  const destination = join(target, templateTarget(path, worker))
  if (existsSync(destination)) fail(`${relative(target, destination)} already exists in the starter: templateTarget must not overwrite it.`)
  mkdirSync(dirname(destination), { recursive: true })
  writeFileSync(destination, fillTemplate(readFileSync(join(templates, path), 'utf8'), values))
  written.push(relative(target, destination))
}
console.log(`\nWrote ${written.length} files: ${written.join(', ')}.`)

// 4. Proof, then the first commit.
run(target, 'bun', 'run', 'init-project', '--check')
run(target, 'bun', 'run', 'check')
run(target, 'bun', 'run', 'test')
run(target, 'git', 'add', '--all')
run(target, 'git', 'commit', '--quiet', '-m', `chore: start ${worker} from the starter`)

// 5. The project's own remote.
if (origin) {
  run(target, 'git', 'remote', 'add', 'origin', origin)
  run(target, 'git', 'push', '--set-upstream', 'origin', 'main')
}

console.log(`
Done: ${target}
- Worker ${worker}${appName ? `, app "${appName}"` : ''}; the starter is the remote \`upstream\` (${from}).
- Next: write docs/${worker}/SPEC.md, then the prototypes and docs/${worker}/PLAN.md (the websiap-* skills in .agents/skills).
- Merge starter updates with \`bun run sync-upstream\`; .github/workflows/sync-upstream.yml does it weekly once pushed.${origin ? '' : '\n- No --origin: add the project\'s repository with `git remote add origin <url>` and `git push -u origin main`.'}`)
