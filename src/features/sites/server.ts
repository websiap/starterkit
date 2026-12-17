import type { Actor, Site } from './contract'
import { makeKeyPair } from './keys'

// Runs inside the Db Durable Object. Only an admin sees sites; for anyone else every site answers like a missing one.

const SITE_COLUMNS = 'id, name, url, ajax_url, status, error, public_key, login_user, notes, last_sync_at, created_at'

const canManage = (actor: Actor) => actor.role === 'admin'

/** Appends to the activity log. Keys, tokens, and login links never go in it (TC-04). */
export function logActivity(sql: SqlStorage, actor: Actor | null, site: Pick<Site, 'id' | 'name'> | null, action: string, result: string, target = '', detail = '') {
  sql.exec('INSERT INTO sit_activity (actor_name, site_id, site_name, action, target, result, detail) VALUES (?, ?, ?, ?, ?, ?, ?)',
    actor?.name ?? 'Sistem', site?.id ?? null, site?.name ?? '', action, target, result, detail)
}

export function listSites(sql: SqlStorage, actor: Actor): Site[] {
  if (!canManage(actor)) return []
  return sql.exec<Site>(`SELECT ${SITE_COLUMNS} FROM sit_sites ORDER BY name COLLATE NOCASE, id`).toArray()
}

export function getSite(sql: SqlStorage, actor: Actor, id: number): Site | null {
  if (!canManage(actor)) return null
  return sql.exec<Site>(`SELECT ${SITE_COLUMNS} FROM sit_sites WHERE id = ?`, id).toArray()[0] ?? null
}

/** A new site waiting for its connector, with a fresh key pair. Null for anyone but an admin. */
export async function createSite(sql: SqlStorage, settingsKey: unknown, actor: Actor, name: string): Promise<Site | null> {
  if (!canManage(actor)) return null
  const keys = await makeKeyPair(settingsKey)
  const site = sql.exec<Site>(`INSERT INTO sit_sites (name, public_key, private_key_enc) VALUES (?, ?, ?) RETURNING ${SITE_COLUMNS}`,
    name, keys.publicKey, keys.privateKeyEnc).one()
  logActivity(sql, actor, site, 'Tambah situs', 'berhasil')
  return site
}
