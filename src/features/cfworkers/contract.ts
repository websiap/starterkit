// Shared by client and server: no React, Hono, or database imports.

/** The git repository a Worker builds from (Workers Builds), when the token can read it. */
export type Repo = { provider: string | null; owner: string | null; name: string; branch: string | null; url: string | null }

export type Worker = {
  account_id: string
  account_name: string
  name: string
  modified_on: string | null
  /** Custom domains served by this Worker. */
  domains: string[]
  /** Zone routes (patterns) that run this Worker. */
  routes: string[]
  /** https://<name>.<account subdomain>.workers.dev when enabled for this Worker. */
  workers_dev: string | null
  repo: Repo | null
}

/** Per account: what its token can read, for the "Ganti token" hints. */
export type WorkersAccount = { account_id: string; name: string; token_id: number; canRead: boolean; canRoutes: boolean; canCi: boolean; synced_at: string | null }

export type WorkersPage = { workers: Worker[]; accounts: WorkersAccount[] }

/** The detail sheet: read live from Cloudflare when it opens. A section that failed is null and named in `errors`. */
export type WorkerDetail = {
  name: string
  account_id: string
  account_name: string
  workers_dev: string | null
  repo: Repo | null
  canCi: boolean
  deployment: { created_on: string | null; author_email: string | null; source: string | null; message: string | null; versions: { version_id: string; percentage: number }[] } | null
  versions: { id: string; number: number | null; created_on: string | null; author_email: string | null; source: string | null; message: string | null }[] | null
  settings: { compatibility_date: string | null; compatibility_flags: string[]; usage_model: string | null; placement: string | null; logpush: boolean | null; observability: boolean | null; bindings: { type: string; name: string }[] } | null
  schedules: string[] | null
  builds: { id: string; status: string | null; outcome: string | null; branch: string | null; commit: string | null; message: string | null; created_on: string | null }[] | null
  /** Build triggers as Cloudflare sent them, when no repository could be read from them (their schema is not documented). */
  rawTriggers: unknown
  errors: string[]
}
