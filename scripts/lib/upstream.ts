// Where a project finds the starter it merges. A project lives either on a `usecase/*` branch of the starter's own
// repository (the starter is `origin/main`) or in a repository of its own made by `bun run new-project`, whose
// `origin` is the project and whose `upstream` remote is the starter (docs/decisions/0003-projects-in-their-own-repositories.md).

/** The remote that holds the starter in a project's own repository. */
export const UPSTREAM_REMOTE = 'upstream'
/** The Worker name of the starter itself (`wrangler.jsonc` on its `main`); a project always has its own. */
export const STARTER_WORKER = 'starter'
/** Where the public starter lives; .github/workflows/sync-upstream.yml has the same default. */
export const STARTER_URL = 'https://github.com/websiap/starterkit.git'

/**
 * The ref a project merges and compares itself with: `upstream/main` when the repository has an `upstream` remote
 * (fetched or not: `origin/main` is then the project, never the starter), else `origin/main` when it exists, else `main`.
 */
export function starterRef(remotes: readonly string[], hasOriginMain: boolean): string {
  if (remotes.includes(UPSTREAM_REMOTE)) return `${UPSTREAM_REMOTE}/main`
  return hasOriginMain ? 'origin/main' : 'main'
}

/**
 * True on the starter's own `main`: the branch `main`, the Worker `starter`, and no `upstream` remote. A project's own
 * repository straight after `git clone` of the starter still has the Worker `starter`, but its `upstream` remote.
 */
export function isStarterMain(branch: string, remotes: readonly string[], worker: string): boolean {
  return branch === 'main' && worker === STARTER_WORKER && !remotes.includes(UPSTREAM_REMOTE)
}

/**
 * Why `ref` cannot be the starter to merge or compare with, or undefined when it is: its `wrangler.jsonc` names
 * another Worker (`refWorker`). That happens in a clone of a project's own repository that never got its `upstream`
 * remote: `origin/main` is then the project itself.
 */
export function notStarterProblem(ref: string, refWorker: string | undefined): string | undefined {
  if (refWorker === STARTER_WORKER) return undefined
  return `${ref} is not the starter: its Worker is ${refWorker ? `"${refWorker}"` : 'unknown'}, not "${STARTER_WORKER}".
A project in its own repository merges the starter from a remote named ${UPSTREAM_REMOTE}. Add it once per clone:
  git remote add ${UPSTREAM_REMOTE} ${STARTER_URL}
Or pass the starter's ref yourself.`
}

/** The remote to fetch before merging `ref` (`upstream/main` → `upstream`), or undefined for a local branch. */
export function remoteOf(ref: string, remotes: readonly string[]): string | undefined {
  const slash = ref.indexOf('/')
  const remote = slash > 0 ? ref.slice(0, slash) : undefined
  return remote !== undefined && remotes.includes(remote) ? remote : undefined
}
