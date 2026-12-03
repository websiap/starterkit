// Shapes shared by the alerts plugin's server, routes, and admin page. Pure.

/** What happened: a server went down, came back, or an admin sent a test. */
export type AlertKind = 'down' | 'up' | 'test'
/** `off`: alerts are turned off or Telegram is not set up, so nothing was sent. */
export type AlertStatus = 'sent' | 'failed' | 'off'

export type AlertEntry = {
  id: number
  created_at: string
  kind: AlertKind
  server_id: number | null
  server_name: string | null
  status: AlertStatus
  error: string | null
}

/** The admin page: whether alerts can go out, and the latest entries. */
export type AlertsOverview = { enabled: boolean; ready: boolean; log: AlertEntry[] }

/** Server-only: holds the bot token. Never returned by a route. */
export type AlertTarget = { token: string; chatId: string }

/** How many entries the log keeps. */
export const LOG_KEEP = 200

export const KIND_LABELS: Record<AlertKind, string> = { down: 'Server mati', up: 'Server pulih', test: 'Pesan tes' }
