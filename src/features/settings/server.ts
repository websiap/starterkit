import { TIMEZONES, type Settings } from './contract'

// Runs inside the AbsensiDb Durable Object. Keys are seeded by the migration; defaults cover a missing row.

export function getSettings(sql: SqlStorage): Settings {
  const rows = Object.fromEntries(sql.exec<{ key: string; value: string }>('SELECT key, value FROM settings').toArray().map((row) => [row.key, row.value]))
  const tolerance = Number(rows.late_tolerance_min)
  return {
    late_tolerance_min: Number.isInteger(tolerance) && tolerance >= 0 ? tolerance : 15,
    timezone: TIMEZONES.find((zone) => zone.value === rows.timezone)?.value ?? 'Asia/Jakarta',
    allow_photo_upload: rows.allow_photo_upload === 'true',
    require_face: rows.require_face === 'true',
  }
}

export function saveSettings(sql: SqlStorage, input: Settings): Settings {
  for (const [key, value] of Object.entries(input)) sql.exec('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value))
  return getSettings(sql)
}
