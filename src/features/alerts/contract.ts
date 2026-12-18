// Alerts (SPEC section 9): shapes shared by the Durable Object, the routes, and the Peringatan page. Pure.

/** What happened; `test` is an admin's test message. */
export type AlertKind = 'down' | 'up' | 'lost' | 'vuln' | 'schedule' | 'test'
/** Telegram: waiting for the alarm, sent, refused, or not set up. */
export type TelegramStatus = 'pending' | 'sending' | 'sent' | 'failed' | 'off'
/** Email: handed to the starter's outbox (its own status follows), or not set up. */
export type EmailStatus = 'queued' | 'sending' | 'sent' | 'failed' | 'off'

export type AlertEntry = {
  id: number
  created_at: string
  kind: AlertKind
  site_id: number | null
  site_name: string
  text: string
  telegram: TelegramStatus
  telegram_error: string | null
  email: EmailStatus
  email_error: string | null
}

/** The Peringatan page: which channels are ready, which kinds are on, and the latest alerts. */
export type AlertsOverview = {
  telegram: boolean
  email: { address: string; ready: boolean }
  kinds: Record<Exclude<AlertKind, 'test'>, boolean>
  log: AlertEntry[]
}

export type TestResult = { telegram: TelegramStatus; telegram_error: string | null; email: EmailStatus }

/** How many entries the log keeps. */
export const LOG_KEEP = 200

export const KIND_LABELS: Record<AlertKind, string> = {
  down: 'Situs turun', up: 'Situs naik lagi', lost: 'Koneksi terputus', vuln: 'Kerentanan baru', schedule: 'Pembaruan terjadwal', test: 'Pesan tes',
}
