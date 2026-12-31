// Runs inside the Db Durable Object: reads Telegram settings and stores the alert log.
// The Bot API is called outside Db (telegram.ts), so a slow Telegram never holds up the database.
import { getSetting } from '@/features/settings/read'
import { getSecret } from '@/features/settings/server'
import { LOG_KEEP, type AlertEntry, type AlertKind, type AlertStatus, type AlertTarget, type AlertsOverview } from './contract'

/** The bot token, or null when none is saved or it cannot be decrypted (SETTINGS_KEY missing or changed). */
async function botToken(storage: DurableObjectStorage, env: Cloudflare.Env): Promise<string | null> {
  try {
    return (await getSecret(storage, env, 'alerts.botToken'))?.trim() || null
  } catch {
    return null
  }
}

async function readyTarget(storage: DurableObjectStorage, env: Cloudflare.Env): Promise<AlertTarget | null> {
  const chatId = getSetting(storage.sql, 'alerts.chatId').trim()
  const token = chatId ? await botToken(storage, env) : null
  return token ? { token, chatId } : null
}

/**
 * Where an alert about `serverId` goes, and the server's name for the message.
 * `force`: an admin's test, sent even while alerts are turned off.
 * A null target means: record the alert as `off`.
 */
export async function prepare(storage: DurableObjectStorage, env: Cloudflare.Env, serverId: number | null, force: boolean) {
  const serverName = serverId === null
    ? null
    : storage.sql.exec<{ name: string }>('SELECT name FROM agents_systems WHERE id = ?', serverId).toArray()[0]?.name ?? null
  const target = force || getSetting(storage.sql, 'alerts.enabled') ? await readyTarget(storage, env) : null
  return { target, serverName }
}

export type AlertRecord = {
  kind: AlertKind
  serverId: number | null
  serverName: string | null
  status: AlertStatus
  error: string | null
}

/** Adds an entry to `alerts_log` and drops the oldest beyond LOG_KEEP (200). */
export function record(sql: SqlStorage, entry: AlertRecord) {
  sql.exec(
    'INSERT INTO alerts_log (created_at, kind, server_id, server_name, status, error) VALUES (?, ?, ?, ?, ?, ?)',
    new Date().toISOString(),
    entry.kind,
    entry.serverId,
    entry.serverName,
    entry.status,
    entry.error,
  )
  sql.exec('DELETE FROM alerts_log WHERE id <= (SELECT id FROM alerts_log ORDER BY id DESC LIMIT 1 OFFSET ?)', LOG_KEEP)
}

export async function overview(storage: DurableObjectStorage, env: Cloudflare.Env): Promise<AlertsOverview> {
  return {
    enabled: getSetting(storage.sql, 'alerts.enabled'),
    ready: (await readyTarget(storage, env)) !== null,
    log: storage.sql.exec<AlertEntry>(
      'SELECT id, created_at, kind, server_id, server_name, status, error FROM alerts_log ORDER BY id DESC LIMIT ?',
      LOG_KEEP,
    ).toArray(),
  }
}
