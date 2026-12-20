// Clients (SPEC section 11): the person or organisation a site belongs to. A site has at most one (`sit_sites.client_id`,
// set from the site page); deleting a client keeps its sites, which then have none (TC-33). Runs inside the Db Durable Object.
import type { Actor, Client, ClientInput } from './contract'
import { canManage, logActivity } from './store'

const CLIENT_SELECT = `SELECT c.id, c.name, c.email, c.notes, c.created_at,
    (SELECT count(*) FROM sit_sites s WHERE s.client_id = c.id) AS sites
  FROM sit_clients c`
const findClient = (sql: SqlStorage, id: number) => sql.exec<Client>(`${CLIENT_SELECT} WHERE c.id = ?`, id).toArray()[0] ?? null

/** Every client, by name. Empty for anyone but an admin. */
export function listClients(sql: SqlStorage, actor: Actor): Client[] {
  if (!canManage(actor)) return []
  return sql.exec<Client>(`${CLIENT_SELECT} ORDER BY c.name COLLATE NOCASE, c.id`).toArray()
}

export function createClient(sql: SqlStorage, actor: Actor, input: ClientInput): Client | null {
  if (!canManage(actor)) return null
  const { id } = sql.exec<{ id: number }>('INSERT INTO sit_clients (name, email, notes) VALUES (?, ?, ?) RETURNING id', input.name, input.email, input.notes).one()
  logActivity(sql, actor, null, 'Tambah klien', 'berhasil', input.name)
  return findClient(sql, id)
}

export function changeClient(sql: SqlStorage, actor: Actor, id: number, input: ClientInput): Client | null {
  if (!canManage(actor)) return null
  const old = findClient(sql, id)
  if (!old) return null
  sql.exec('UPDATE sit_clients SET name = ?, email = ?, notes = ? WHERE id = ?', input.name, input.email, input.notes, id)
  logActivity(sql, actor, null, 'Ubah klien', 'berhasil', input.name, old.name !== input.name ? `Sebelumnya ${old.name}.` : '')
  return findClient(sql, id)
}

/** Its sites stay, without a client (the foreign key sets theirs to null). */
export function removeClient(sql: SqlStorage, actor: Actor, id: number): { sites: number } | null {
  if (!canManage(actor)) return null
  const old = findClient(sql, id)
  if (!old) return null
  sql.exec('DELETE FROM sit_clients WHERE id = ?', id)
  logActivity(sql, actor, null, 'Hapus klien', 'berhasil', old.name, old.sites ? `${old.sites} situs kini tanpa klien.` : '')
  return { sites: old.sites }
}
