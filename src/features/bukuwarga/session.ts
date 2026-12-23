// Who a resident's request comes from (SPEC 9.2). `session` is the hash of the token in the cookie.

export const linkToken = (sql: SqlStorage) => sql.exec<{ token: string }>('SELECT token FROM bukuwarga_link WHERE id = 1').one().token

/** The house a session belongs to, or null when it ended or the link was replaced. Every method for residents starts here. */
export function houseOf(sql: SqlStorage, token: string, session: string): number | null {
  if (linkToken(sql) !== token) return null
  return sql.exec<{ house_id: number }>('SELECT house_id FROM bukuwarga_house_sessions WHERE token_hash = ? AND expires_at > ?', session, Date.now()).toArray()[0]?.house_id ?? null
}
