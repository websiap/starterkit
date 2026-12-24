// Who is asking, and how people are named (docs/armada/SPEC.md 2). Runs only inside the Durable Object.

export type Viewer = { id: number; admin: boolean }

/** The caller's role, read here so that access never depends on what the Worker passed. */
export const viewerOf = (sql: SqlStorage, userId: number): Viewer => ({
  id: userId, admin: sql.exec("SELECT 1 FROM users WHERE id = ? AND role = 'admin' AND active = 1", userId).toArray().length > 0,
})

export const isActive = (sql: SqlStorage, userId: number) => sql.exec('SELECT 1 FROM users WHERE id = ? AND active = 1', userId).toArray().length > 0

/** A login is a phone number: only admins, and the person themselves, ever see it in place of a missing name. */
export const nameOf = (person: { id: number; username: string; display_name: string | null }, viewer: Viewer) =>
  person.display_name || (viewer.admin || person.id === viewer.id ? person.username : 'Tanpa nama')
