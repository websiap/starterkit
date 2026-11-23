// Shared by client and server: no React, Hono, or database imports.

export type Worker = {
  account_id: string
  account_name: string
  name: string
  modified_on: string | null
  /** Custom domains served by this Worker. */
  domains: string[]
  /** Zone routes (patterns) that run this Worker. */
  routes: string[]
}

/** Per account: whether its token can read Workers and routes, for the "Ganti token" hint. */
export type WorkersAccount = { account_id: string; name: string; token_id: number; canRead: boolean; canRoutes: boolean; synced_at: string | null }

export type WorkersPage = { workers: Worker[]; accounts: WorkersAccount[] }
