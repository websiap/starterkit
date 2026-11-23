// Reading a repository from Workers Builds triggers. Their response schema is not documented ("unknown"), so this looks
// in the places the Builds guide names (git_repository, provider_account_name, repo_name, branch) and in likely
// alternatives, and returns null when none fits. Pure.
import type { Repo } from './contract'

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)
const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : null)

function fromTrigger(t: Record<string, unknown>): Repo | null {
  const src = obj(t.repo_connection) ?? obj(t.git_repository) ?? obj(t.repository) ?? obj(t.repo) ?? t
  const name = str(src.repo_name) ?? str(src.name)
  if (!name) return null
  const provider = str(src.provider_type) ?? str(t.provider_type)
  const owner = str(src.provider_account_name) ?? str(src.owner) ?? str(t.provider_account_name)
  const includes = Array.isArray(t.branch_includes) ? str(t.branch_includes[0]) : null
  const branch = str(t.branch) ?? str(src.branch) ?? (includes && includes !== '*' ? includes : null)
  const host = provider === 'gitlab' ? 'gitlab.com' : provider === 'github' || !provider ? 'github.com' : null
  return { provider, owner, name, branch, url: host && owner ? `https://${host}/${owner}/${name}` : null }
}

/** The repository of a Worker's build triggers: the production trigger's when it can tell, else the first that names one. */
export function repoFromTriggers(result: unknown): Repo | null {
  const list = (Array.isArray(result) ? result : obj(result)?.triggers ?? obj(result)?.items ?? []) as unknown[]
  const triggers = list.map(obj).filter((t): t is Record<string, unknown> => !!t)
  const production = triggers.filter((t) => t.environment === 'production' || t.is_production === true || /prod/i.test(String(t.trigger_name ?? '')))
  for (const t of [...production, ...triggers]) {
    const repo = fromTrigger(t)
    if (repo) return repo
  }
  return null
}
