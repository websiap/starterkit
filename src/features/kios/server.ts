// SQL and rules of the kios plugin. Runs only inside the Durable Object.

export type Profile = { name: string; about: string; avatarKey: string | null; bannerKey: string | null }

export function getProfile(sql: SqlStorage): Profile {
  const row = sql.exec<{ name: string; about: string; avatar_key: string | null; banner_key: string | null }>(
    'SELECT name, about, avatar_key, banner_key FROM kios_profile WHERE id = 1').one()
  return { name: row.name, about: row.about, avatarKey: row.avatar_key, bannerKey: row.banner_key }
}
