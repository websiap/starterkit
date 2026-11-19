// The business profile: the text settings and the logo. Runs inside the Db Durable Object.
import { getSetting } from '@/features/settings/read'
import type { BusinessProfile, LogoInput } from './profile'

export function businessProfile(sql: SqlStorage): BusinessProfile {
  const logo = sql.exec<{ data_url: string }>('SELECT data_url FROM business_logo WHERE id = 1').toArray()[0]?.data_url ?? ''
  return {
    name: getSetting(sql, 'site.title'), address: getSetting(sql, 'business.address'), phone: getSetting(sql, 'business.phone'), email: getSetting(sql, 'business.email'),
    npwp: getSetting(sql, 'business.npwp'), bank: getSetting(sql, 'business.bank'), footer: getSetting(sql, 'business.footer'), logo,
  }
}

/** Replaces the logo, or removes it (`dataUrl` null). */
export function setLogo(sql: SqlStorage, userId: number, input: LogoInput): BusinessProfile {
  if (input.dataUrl === null) sql.exec('DELETE FROM business_logo WHERE id = 1')
  else sql.exec(`INSERT INTO business_logo (id, data_url, updated_by) VALUES (1, ?, ?)
    ON CONFLICT(id) DO UPDATE SET data_url = excluded.data_url, updated_by = excluded.updated_by, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`, input.dataUrl, userId)
  return businessProfile(sql)
}
