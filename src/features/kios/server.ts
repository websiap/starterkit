// The creator's profile. Runs only inside the Durable Object. Edited on /admin/tampilan (phase 2).
import type { Profile, SocialLink } from './contract'

export function getProfile(sql: SqlStorage): Profile {
  const row = sql.exec<{ name: string; about: string; avatar_key: string | null; banner_key: string | null; social: string }>(
    'SELECT name, about, avatar_key, banner_key, social FROM kios_profile WHERE id = 1').one()
  return { name: row.name, about: row.about, avatarKey: row.avatar_key, bannerKey: row.banner_key, social: JSON.parse(row.social) as SocialLink[] }
}
