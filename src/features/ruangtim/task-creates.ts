// Durable receipts survive deletion of the created row: a retry must never recreate a deleted task.
import { sendId, type Failure } from './contract'

type Kind = 'card' | 'list' | 'checklist' | 'item' | 'folder' | 'doc' | 'post' | 'event' | 'checkin' | 'room'
export type CreateReceipt = { id: number; files?: { from: string; to: string }[] }

/** Call only after checking current permissions on the source and destination. */
export function replayCreate(sql: SqlStorage, actorId: number, operation: string, destination: string, value: unknown): CreateReceipt | Failure | undefined {
  const clientId = sendId(value)
  if (typeof clientId === 'object') return clientId
  if (!clientId) return undefined
  const row = sql.exec<{ result: string }>('SELECT result FROM rt_task_creates WHERE actor_id = ? AND operation = ? AND destination = ? AND client_id = ?',
    actorId, operation, destination, clientId).toArray()[0]
  return row ? JSON.parse(row.result) as CreateReceipt : undefined
}

export function recordCreate(sql: SqlStorage, actorId: number, operation: string, destination: string, clientId: string | undefined, kind: Kind, result: CreateReceipt) {
  if (clientId) sql.exec('INSERT INTO rt_task_creates (actor_id, operation, destination, client_id, result_type, result_id, result) VALUES (?, ?, ?, ?, ?, ?, ?)',
    actorId, operation, destination, clientId.toLowerCase(), kind, result.id, JSON.stringify(result))
}

/** The viewer is an authenticated database user ID, never request SQL. Other readers get no correlation token. */
export const createIdSql = (kind: Kind, alias: string, viewerId: number) =>
  `(SELECT client_id FROM rt_task_creates WHERE actor_id = ${viewerId} AND result_type = '${kind}' AND result_id = ${alias}.id) AS client_id`

export const removedCreate: Failure = { error: 'Hasil pembuatan sudah tidak tersedia. Muat ulang sebelum membuat yang baru.', status: 409 }
