import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { NoteInput } from './contract'
import * as notes from './server'

const plugin = definePlugin({
  name: 'notes',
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
