// The creator's profile and theme (SPEC 6). Runs only inside the Durable Object.
import type { Profile, Written } from './contract'
import { unusedKeys } from './pages'
import type { ProfileInput, SocialLink } from './profile'
import { storedTheme } from './theme'

type Row = { name: string; about: string; avatar_key: string | null; banner_key: string | null; social: string; theme: string }

export function getProfile(sql: SqlStorage): Profile {
  const row = sql.exec<Row>('SELECT name, about, avatar_key, banner_key, social, theme FROM kios_profile WHERE id = 1').one()
  const social = JSON.parse(row.social) as unknown
  return {
    name: row.name, about: row.about, avatarKey: row.avatar_key ?? '', bannerKey: row.banner_key ?? '',
    social: Array.isArray(social) ? social as SocialLink[] : [], theme: storedTheme(JSON.parse(row.theme)),
  }
}

/** Saves the profile and theme, read by `parseProfile` in the route. Answers the images it no longer uses. */
export function saveProfile(sql: SqlStorage, input: ProfileInput): Written<Profile> {
  const before = getProfile(sql)
  sql.exec('UPDATE kios_profile SET name = ?, about = ?, avatar_key = ?, banner_key = ?, social = ?, theme = ?, updated_at = ? WHERE id = 1',
    input.name, input.about, input.avatarKey || null, input.bannerKey || null, JSON.stringify(input.social), JSON.stringify(input.theme), Date.now())
  const old = [before.avatarKey, before.bannerKey, before.theme.bgImageKey].filter(Boolean)
  return { ok: true, value: getProfile(sql), unusedKeys: unusedKeys(sql, old) }
}
