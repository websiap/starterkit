// `bun run new-project <folder> <worker-name> [--app-name "My App"] [--origin <url>] [--from <starter>]`
// `bun run new-project --branch <worker-name> [--app-name "My App"]`
// Starts a project on the starter, in one of its two homes (docs/decisions/0003-projects-in-their-own-repositories.md):
// a repository of its own, or a branch `usecase/<worker-name>` of the starter's repository.
//
//   1. repository: clone the starter's `main` into <folder> (which must not exist), its remote named `upstream`;
//      --branch: fetch the starter's `main` and check out a new branch from it in its own worktree, next to the main
//      checkout (`../<main checkout>-<worker-name>`);
//   2. `bun install`, then `init-project <worker-name> [--app-name]` names the Worker and its Durable Object class;
//   3. copy templates/project (scripts/lib/templates.ts) into AGENTS.project.md and docs/<worker-name>/;
//   4. `init-project --check`, `check`, and `test`; then the first commit;
//   5. with --origin (repository only): add the project's own remote as `origin` and push `main` to it.
//      A branch is never pushed here: the starter's repository is public.
//
// --from names the starter to clone (a URL or a path); by default, the URL of the remote this checkout takes the
// starter from (`upstream`, else `origin`). Later merges from it: `bun run sync-upstream`.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { isWorkerName, readWorker } from './lib/project-identity'
import { fillTemplate, TEMPLATE_ROOT, templateTarget, type TemplateValues } from './lib/templates'
import { notStarterProblem, remoteOf, starterRef, UPSTREAM_REMOTE } from './lib/upstream'

const USAGE = `Usage:
  bun run new-project <folder> <worker-name> [--app-name "My App"] [--origin <url>] [--from <starter>]   (its own repository)
  bun run new-project --branch <worker-name> [--app-name "My App"]                                       (a usecase/* branch of the starter)`
const here = resolve(import.meta.dirname, '..')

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
const fromOption = option('--from')
const asBranch = args.includes('--branch')
if (asBranch) {
  args.splice(args.indexOf('--branch'), 1)
  if (origin || fromOption) fail(`--origin and --from are for a project in its own repository, not for --branch.\n${USAGE}`)
}
const [folder, worker, ...rest] = asBranch ? [branchFolder(args[0] ?? ''), ...args] : args
if (!folder || !worker || rest.length || [folder, worker].some((arg) => arg.startsWith('-'))) fail(USAGE)
if (!isWorkerName(worker)) fail(`"${worker}" is not a valid Worker name: lowercase letters, digits, and dashes (not at either end), at most 63 characters.`)
if (worker === 'starter') fail('The Worker name `starter` is the starter\'s own: pick the project\'s name.')
const target = resolve(folder)
if (existsSync(target)) fail(`${target} already exists: pick a new folder.`)

/** The URL of the remote this checkout takes the starter from. */
function defaultStarter(): string {
  const remotes = (git(here, 'remote') ?? '').split('\n').filter(Boolean)
  const remote = remoteOf(starterRef(remotes, git(here, 'rev-parse', '--verify', '--quiet', 'origin/main') !== undefined), remotes)
  const url = remote && git(here, 'remote', 'get-url', remote)
  return url || fail('This checkout has no `upstream` or `origin` remote to clone the starter from: pass --from <url>.')
}

/** Where a project branch is checked out: next to the main checkout, also when this script runs in another worktree. */
function branchFolder(worker: string): string {
  const common = git(here, 'rev-parse', '--path-format=absolute', '--git-common-dir') ?? fail('--branch needs a Git checkout of the starter.')
  const main = dirname(common)
  return join(dirname(main), `${basename(main)}-${worker}`)
}

/** Clones the starter's `main` (not whatever branch its HEAD names) as the project's `main`; returns the starter's URL. */
function cloneStarter(): string {
  const from = fromOption ?? defaultStarter()
  run(process.cwd(), 'git', 'clone', '--origin', UPSTREAM_REMOTE, '--branch', 'main', from, target)
  return from
}

/** Checks out a new `usecase/<worker>` branch from the starter's `main` in its own worktree; returns the starter's ref. */
function addBranch(branch: string): string {
  const remotes = (git(here, 'remote') ?? '').split('\n').filter(Boolean)
  if (remotes.includes(UPSTREAM_REMOTE)) fail('This is a project\'s own repository (it has the remote `upstream`): run --branch in a checkout of the starter.')
  // All of the starter's remote, so a branch of this name made on another computer is seen below.
  if (remotes.includes('origin')) run(here, 'git', 'fetch', 'origin')
  const ref = starterRef(remotes, git(here, 'rev-parse', '--verify', '--quiet', 'origin/main') !== undefined)
  const problem = notStarterProblem(ref, readWorker(git(here, 'show', `${ref}:wrangler.jsonc`) ?? ''))
  if (problem) fail(problem)
  for (const existing of [`refs/heads/${branch}`, `refs/remotes/origin/${branch}`]) {
    if (git(here, 'rev-parse', '--verify', '--quiet', existing) !== undefined) fail(`${existing} already exists: pick another name, or check that branch out with \`git worktree add ${target} ${branch}\`.`)
  }
  // --no-track: a plain `git push` must never aim at the starter's main.
  run(here, 'git', 'worktree', 'add', '--no-track', '-b', branch, target, ref)
  return ref
}

/** Every file under a folder, as paths relative to it. */
function filesIn(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort()
}

// 1. The checkout. It starts at the ref `init-project --check` and `sync-upstream` compare with and merge:
// `upstream/main` in a repository of its own, `origin/main` on a branch.
const branch = asBranch ? `usecase/${worker}` : 'main'
const starter = asBranch ? addBranch(branch) : cloneStarter()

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
- Worker ${worker}${appName ? `, app "${appName}"` : ''}; ${asBranch ? `branch ${branch}, from ${starter}` : `the starter is the remote \`upstream\` (${starter})`}.
- Next: write docs/${worker}/SPEC.md, then the prototypes and docs/${worker}/PLAN.md (the websiap-* skills in .agents/skills).
${asBranch
    ? `- Not pushed. \`git push -u origin ${branch}\` publishes it to everyone who can read the starter's repository; from then on GitHub Actions merges the starter's \`main\` into it. By hand: \`bun run sync-main\`.`
    : `- Merge starter updates with \`bun run sync-upstream\`; .github/workflows/sync-upstream.yml does it weekly once pushed.${origin ? '' : '\n- No --origin: add the project\'s repository with `git remote add origin <url>` and `git push -u origin main`.'}`}`)
