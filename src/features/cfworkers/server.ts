// SQL of the Workers plugin (read-only): scripts, custom domains, and routes of every account. Runs only inside the
// Durable Object; every function is synchronous.
import type { Perm } from '@/features/cf/contract'
import type { Repo, WorkersPage } from './contract'

export const MIGRATION = `CREATE TABLE cfworkers_scripts (
    account_id TEXT NOT NULL REFERENCES cf_accounts(account_id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    modified_on TEXT,
    PRIMARY KEY (account_id, name)
  );
  CREATE TABLE cfworkers_domains (
    hostname TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES cf_accounts(account_id) ON DELETE CASCADE,
    service TEXT NOT NULL
  );
  CREATE TABLE cfworkers_routes (
    route_id TEXT PRIMARY KEY,
    zone_id TEXT NOT NULL REFERENCES cf_zones(zone_id) ON DELETE CASCADE,
    account_id TEXT NOT NULL,
    pattern TEXT NOT NULL,
    script TEXT
  );`

export const MIGRATION_DETAIL = `ALTER TABLE cfworkers_scripts ADD COLUMN tag TEXT;
  ALTER TABLE cfworkers_scripts ADD COLUMN workers_dev INTEGER;
  ALTER TABLE cfworkers_scripts ADD COLUMN repo TEXT;
  CREATE TABLE cfworkers_subdomains (
    account_id TEXT PRIMARY KEY REFERENCES cf_accounts(account_id) ON DELETE CASCADE,
    subdomain TEXT
  );`

const accountExists = (sql: SqlStorage, accountId: string) => sql.exec('SELECT 1 FROM cf_accounts WHERE account_id = ?', accountId).toArray().length > 0

/** Makes an account's scripts match the list. Rows are updated in place, so the per-Worker details (workers.dev, repo) stay. */
export function replaceScripts(sql: SqlStorage, accountId: string, scripts: { name: string; modified_on: string | null; tag: string | null }[]) {
  if (!accountExists(sql, accountId)) return
  const keep = new Set(scripts.map((s) => s.name))
  for (const { name } of sql.exec<{ name: string }>('SELECT name FROM cfworkers_scripts WHERE account_id = ?', accountId).toArray()) {
    if (!keep.has(name)) sql.exec('DELETE FROM cfworkers_scripts WHERE account_id = ? AND name = ?', accountId, name)
  }
  for (const s of scripts) sql.exec(`INSERT INTO cfworkers_scripts (account_id, name, modified_on, tag) VALUES (?, ?, ?, ?)
    ON CONFLICT(account_id, name) DO UPDATE SET modified_on = excluded.modified_on, tag = excluded.tag`, accountId, s.name, s.modified_on, s.tag)
}

/** A Worker's own details, from its sync step. `repo` undefined leaves the stored one (the token cannot read builds). */
export function setScriptDetails(sql: SqlStorage, accountId: string, name: string, workersDev: boolean | null, repo: Repo | null | undefined) {
  sql.exec('UPDATE cfworkers_scripts SET workers_dev = ? WHERE account_id = ? AND name = ?', workersDev === null ? null : workersDev ? 1 : 0, accountId, name)
  if (repo !== undefined) sql.exec('UPDATE cfworkers_scripts SET repo = ? WHERE account_id = ? AND name = ?', repo ? JSON.stringify(repo) : null, accountId, name)
}

export function setSubdomain(sql: SqlStorage, accountId: string, subdomain: string | null) {
  if (accountExists(sql, accountId)) sql.exec('INSERT OR REPLACE INTO cfworkers_subdomains (account_id, subdomain) VALUES (?, ?)', accountId, subdomain)
}

export const accountScripts = (sql: SqlStorage, accountId: string) =>
  sql.exec<{ name: string; tag: string | null }>('SELECT name, tag FROM cfworkers_scripts WHERE account_id = ? ORDER BY name', accountId).toArray()

/** One Worker of one account with what the detail sheet needs from the snapshot. Null when it is not that account's. */
export function scriptOf(sql: SqlStorage, accountId: string, name: string) {
  const row = sql.exec<{ name: string; tag: string | null; account_name: string; perms: string; workers_dev: number | null; repo: string | null; subdomain: string | null }>(
    `SELECT s.name, s.tag, a.name AS account_name, a.perms, s.workers_dev, s.repo, d.subdomain FROM cfworkers_scripts s JOIN cf_accounts a ON a.account_id = s.account_id
     LEFT JOIN cfworkers_subdomains d ON d.account_id = s.account_id WHERE s.account_id = ? AND s.name = ?`, accountId, name).toArray()[0]
  return row ? { ...row, perms: JSON.parse(row.perms) as Perm[], workers_dev: devUrl(row.name, row.workers_dev, row.subdomain), repo: row.repo ? JSON.parse(row.repo) as Repo : null } : null
}

const devUrl = (name: string, enabled: number | null, subdomain: string | null) => (enabled && subdomain ? `https://${name}.${subdomain}.workers.dev` : null)

export function replaceDomains(sql: SqlStorage, accountId: string, domains: { hostname: string; service: string }[]) {
  if (!accountExists(sql, accountId)) return
  sql.exec('DELETE FROM cfworkers_domains WHERE account_id = ?', accountId)
  for (const d of domains) sql.exec('INSERT OR REPLACE INTO cfworkers_domains (hostname, account_id, service) VALUES (?, ?, ?)', d.hostname.toLowerCase(), accountId, d.service)
}

export function replaceRoutes(sql: SqlStorage, zoneId: string, accountId: string, routes: { id: string; pattern: string; script?: string | null }[]) {
  if (!sql.exec('SELECT 1 FROM cf_zones WHERE zone_id = ?', zoneId).toArray().length) return
  sql.exec('DELETE FROM cfworkers_routes WHERE zone_id = ?', zoneId)
  for (const r of routes) sql.exec('INSERT OR REPLACE INTO cfworkers_routes (route_id, zone_id, account_id, pattern, script) VALUES (?, ?, ?, ?, ?)', r.id, zoneId, accountId, r.pattern, r.script ?? null)
}

/** Every Worker with its domains and routes, and every account with what its token may read. */
export function workers(sql: SqlStorage): WorkersPage {
  const domains = sql.exec<{ account_id: string; service: string; hostname: string }>('SELECT account_id, service, hostname FROM cfworkers_domains ORDER BY hostname').toArray()
  const routes = sql.exec<{ account_id: string; script: string; pattern: string }>('SELECT account_id, script, pattern FROM cfworkers_routes WHERE script IS NOT NULL ORDER BY pattern').toArray()
  const list = sql.exec<{ account_id: string; account_name: string; name: string; modified_on: string | null; workers_dev: number | null; repo: string | null; subdomain: string | null }>(
    `SELECT s.account_id, a.name AS account_name, s.name, s.modified_on, s.workers_dev, s.repo, d.subdomain FROM cfworkers_scripts s
     JOIN cf_accounts a ON a.account_id = s.account_id LEFT JOIN cfworkers_subdomains d ON d.account_id = s.account_id
     ORDER BY a.name COLLATE NOCASE, s.name`).toArray()
  const accounts = sql.exec<{ account_id: string; name: string; token_id: number; perms: string; status: string; synced_at: string | null }>(
    `SELECT a.account_id, a.name, a.token_id, a.perms, t.status, a.synced_at FROM cf_accounts a JOIN cf_tokens t ON t.id = a.token_id ORDER BY a.name COLLATE NOCASE`).toArray()
  return {
    workers: list.map(({ workers_dev, repo, subdomain, ...w }) => ({
      ...w,
      workers_dev: devUrl(w.name, workers_dev, subdomain),
      repo: repo ? JSON.parse(repo) as Repo : null,
      domains: domains.filter((d) => d.account_id === w.account_id && d.service === w.name).map((d) => d.hostname),
      routes: routes.filter((r) => r.account_id === w.account_id && r.script === w.name).map((r) => r.pattern),
    })),
    accounts: accounts.map(({ perms, status, ...a }) => {
      const p = JSON.parse(perms) as Perm[]
      return { ...a, canRead: status === 'ok' && p.includes('workers'), canRoutes: status === 'ok' && p.includes('routes'), canCi: status === 'ok' && p.includes('ci') }
    }),
  }
}
