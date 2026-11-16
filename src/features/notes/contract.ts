// Shared by client and server: no React, Hono, or database imports.

export type NoteStatus = 'draft' | 'published'

export type Note = {
  id: number
  title: string
  content: string
  status: NoteStatus
  created_at: string
  updated_at: string
}

/** What the list shows; the (large) content is fetched with the single note. */
export type NoteSummary = Omit<Note, 'content'>

export type NoteInput = Pick<Note, 'title' | 'content' | 'status'>

export const NOTE_LIMITS = { title: 200, content: 100_000 } as const

/** Validates untrusted input. Returns null when any field is missing or out of range. */
export function parseNote(value: unknown): NoteInput | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const { title, content, status } = value as Record<string, unknown>
  if (typeof title !== 'string' || typeof content !== 'string') return null
  if (status !== 'draft' && status !== 'published') return null
  const note: NoteInput = { title: title.trim(), content: content.trim(), status }
  if (!note.title || note.title.length > NOTE_LIMITS.title || !note.content || note.content.length > NOTE_LIMITS.content) return null
  return note
}
