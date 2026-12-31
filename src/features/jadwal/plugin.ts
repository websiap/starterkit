import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Change, Input } from './contract'
import { migrations } from './schema'
import { change } from './server'
import { readDraft, readPublished, readState } from './store'

const plugin = definePlugin({
  name: 'jadwal',
  after: ['auth', 'settings'],
  migrations,
  rpc: {
    jadwalState: read(({ sql }: RpcContext, term: number | null) => readState(sql, term)),
    jadwalDraft: read(({ sql }: RpcContext, id: number) => readDraft(sql, id)),
    /** The published timetable for a public address: null for one that does not work, `text` is null without a timetable. */
    jadwalShared: read(({ sql }: RpcContext, code: string) => { const { link, school, text } = readPublished(sql); return link?.enabled && link.code === code ? { school, text } : null }),
    jadwalPublished: read(({ sql }: RpcContext) => readPublished(sql).text),
    jadwalChange: write(({ storage }: RpcContext, actor: number, term: number | null, name: Change, input: Input<Change>) => change(storage, actor, term, name, input)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
