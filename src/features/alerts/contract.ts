// Shapes shared by the alerts plugin's server, routes, and admin page. Pure.

export type AlertKind =
  | 'down'
  | 'up'
  | 'cpu_high'
  | 'cpu_ok'
  | 'mem_high'
  | 'mem_ok'
  | 'disk_high'
  | 'disk_ok'
  | 'test'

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

/** Extra context for formatting an alert message. */
export type AlertDetail = {
  awayMs?: number
  value?: number
  threshold?: number
}

/** How many entries the log keeps. */
export const LOG_KEEP = 200

export const KIND_LABELS: Record<AlertKind, string> = {
  down: 'Server mati',
  up: 'Server pulih',
  cpu_high: 'CPU tinggi',
  cpu_ok: 'CPU normal',
  mem_high: 'Memori tinggi',
  mem_ok: 'Memori normal',
  disk_high: 'Disk penuh',
  disk_ok: 'Disk normal',
  test: 'Pesan tes',
}
