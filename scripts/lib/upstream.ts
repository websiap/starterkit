// Where a project finds the starter it merges. A project lives either on a `usecase/*` branch of the starter's own
// repository (the starter is `origin/main`) or in a repository of its own made by `bun run new-project`, whose
// `origin` is the project and whose `upstream` remote is the starter (docs/decisions/0003-projects-in-their-own-repositories.md).

/** The remote that holds the starter in a project's own repository. */
export const UPSTREAM_REMOTE = 'upstream'

/**
 * The ref a project merges and compares itself with: `upstream/main` when the repository has an `upstream` remote
 * (fetched or not: `origin/main` is then the project, never the starter), else `origin/main` when it exists, else `main`.
 */
export function starterRef(remotes: readonly string[], hasOriginMain: boolean): string {
  if (remotes.includes(UPSTREAM_REMOTE)) return `${UPSTREAM_REMOTE}/main`
  return hasOriginMain ? 'origin/main' : 'main'
}

/** True on the starter's own `main`: a project is never there (its own repository has an `upstream` remote). */
export function isStarterMain(branch: string, remotes: readonly string[]): boolean {
  return branch === 'main' && !remotes.includes(UPSTREAM_REMOTE)
}

/** The remote to fetch before merging `ref` (`upstream/main` → `upstream`), or undefined for a local branch. */
export function remoteOf(ref: string, remotes: readonly string[]): string | undefined {
  const slash = ref.indexOf('/')
  const remote = slash > 0 ? ref.slice(0, slash) : undefined
  return remote !== undefined && remotes.includes(remote) ? remote : undefined
}
