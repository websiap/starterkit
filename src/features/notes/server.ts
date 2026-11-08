import type { ListPage } from '@/features/list/contract'
import { listPage, parseListQuery, type ListSpec } from '@/server/list'
import type { Note, NoteInput, NoteSummary } from './contract'

// Runs inside the RuangCmsDb Durable Object. Every query for a user's notes filters by owner, so a note
// that belongs to someone else behaves exactly like a missing one (no existence leak).

export type PublishedNote = Note & { author: string }

const NOTE_LIST: ListSpec = {
  search: 'title',
  sort: { title: 'title COLLATE NOCASE', status: 'status', updated_at: 'updated_at' },
  defaultSort: '-updated_at',
  facets: { status: { column: 'status', values: { draft: 'draft', published: 'published' } } },
}

/** `search` is the raw query string of the request (q, sort, page, size, status). */
export function listNotes(sql: SqlStorage, userId: number, search: string): ListPage<NoteSummary> {
  return listPage<NoteSummary>(sql, 'notes', 'id, title, status, created_at, updated_at', NOTE_LIST, parseListQuery(new URLSearchParams(search), NOTE_LIST), { where: 'user_id = ?', params: [userId] })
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
