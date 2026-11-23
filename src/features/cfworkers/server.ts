// SQL of the Workers plugin (read-only): scripts, custom domains, and routes of every account. Runs only inside the
// Durable Object; every function is synchronous.
import type { Perm } from '@/features/cf/contract'
import type { WorkersPage } from './contract'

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

const accountExists = (sql: SqlStorage, accountId: string) => sql.exec('SELECT 1 FROM cf_accounts WHERE account_id = ?', accountId).toArray().length > 0

export function replaceScripts(sql: SqlStorage, accountId: string, scripts: { name: string; modified_on: string | null }[]) {
  if (!accountExists(sql, accountId)) return
  sql.exec('DELETE FROM cfworkers_scripts WHERE account_id = ?', accountId)
  for (const s of scripts) sql.exec('INSERT OR REPLACE INTO cfworkers_scripts (account_id, name, modified_on) VALUES (?, ?, ?)', accountId, s.name, s.modified_on)
}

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
  const list = sql.exec<{ account_id: string; account_name: string; name: string; modified_on: string | null }>(
    `SELECT s.account_id, a.name AS account_name, s.name, s.modified_on FROM cfworkers_scripts s JOIN cf_accounts a ON a.account_id = s.account_id
     ORDER BY a.name COLLATE NOCASE, s.name`).toArray()
  const accounts = sql.exec<{ account_id: string; name: string; token_id: number; perms: string; status: string; synced_at: string | null }>(
    `SELECT a.account_id, a.name, a.token_id, a.perms, t.status, a.synced_at FROM cf_accounts a JOIN cf_tokens t ON t.id = a.token_id ORDER BY a.name COLLATE NOCASE`).toArray()
  return {
    workers: list.map((w) => ({
      ...w,
      domains: domains.filter((d) => d.account_id === w.account_id && d.service === w.name).map((d) => d.hostname),
      routes: routes.filter((r) => r.account_id === w.account_id && r.script === w.name).map((r) => r.pattern),
    })),
    accounts: accounts.map(({ perms, status, ...a }) => {
      const p = JSON.parse(perms) as Perm[]
      return { ...a, canRead: status === 'ok' && p.includes('workers'), canRoutes: status === 'ok' && p.includes('routes') }
    }),
  }
}
