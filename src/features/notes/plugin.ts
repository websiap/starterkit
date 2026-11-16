import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { NoteInput } from './contract'
import * as notes from './server'

const plugin = definePlugin({
  name: 'notes',
  after: ['auth'],
  migrations: [
    // Named before plugins existed; databases have recorded it, so it keeps this name. New ones: `notes_0001_*`.
    {
      name: '0002_notes',
      sql: `CREATE TABLE notes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
    content TEXT NOT NULL CHECK(length(content) BETWEEN 1 AND 100000),
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'published')),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX notes_user ON notes(user_id, updated_at DESC);`,
    },
  ],
  rpc: {
    listNotes: read(({ sql }: RpcContext, userId: number, search: string) => notes.listNotes(sql, userId, search)),
    getNote: read(({ sql }: RpcContext, userId: number, id: number) => notes.getNote(sql, userId, id)),
    saveNote: write(({ sql }: RpcContext, userId: number, input: NoteInput, id?: number) => notes.saveNote(sql, userId, input, id)),
    deleteNote: write(({ sql }: RpcContext, userId: number, id: number) => notes.deleteNote(sql, userId, id)),
    findPublishedNote: read(({ sql }: RpcContext, id: number) => notes.findPublishedNote(sql, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
