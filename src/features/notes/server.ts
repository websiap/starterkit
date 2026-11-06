import type { Note, NoteInput } from './contract'

// Runs inside the Db Durable Object. Every query for a user's notes filters by owner, so a note
// that belongs to someone else behaves exactly like a missing one (no existence leak).

export type PublishedNote = Note & { author: string }

export function listNotes(sql: SqlStorage, userId: number): Note[] {
  return sql.exec<Note>('SELECT id, title, content, status, created_at, updated_at FROM notes WHERE user_id = ? ORDER BY updated_at DESC, id DESC', userId).toArray()
}

export function getNote(sql: SqlStorage, userId: number, id: number): Note | null {
  return sql.exec<Note>('SELECT id, title, content, status, created_at, updated_at FROM notes WHERE id = ? AND user_id = ?', id, userId).toArray()[0] ?? null
}

/** Creates a note when `id` is undefined; otherwise updates it if the user owns it. */
export function saveNote(sql: SqlStorage, userId: number, input: NoteInput, id?: number): Note | null {
  const query = id === undefined
    ? sql.exec<Note>('INSERT INTO notes (user_id, title, content, status) VALUES (?, ?, ?, ?) RETURNING id, title, content, status, created_at, updated_at', userId, input.title, input.content, input.status)
    : sql.exec<Note>(`UPDATE notes SET title = ?, content = ?, status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
        WHERE id = ? AND user_id = ? RETURNING id, title, content, status, created_at, updated_at`, input.title, input.content, input.status, id, userId)
  return query.toArray()[0] ?? null
}

export function deleteNote(sql: SqlStorage, userId: number, id: number): boolean {
  return sql.exec('DELETE FROM notes WHERE id = ? AND user_id = ? RETURNING id', id, userId).toArray().length !== 0
}

/** Public read: published notes of active accounts only. */
export function findPublishedNote(sql: SqlStorage, id: number): PublishedNote | null {
  return sql.exec<PublishedNote>(`SELECT notes.id, notes.title, notes.content, notes.status, notes.created_at, notes.updated_at, users.username AS author
    FROM notes JOIN users ON users.id = notes.user_id
    WHERE notes.id = ? AND notes.status = 'published' AND users.active = 1`, id).toArray()[0] ?? null
}
