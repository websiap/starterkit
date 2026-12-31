import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Change, Input } from './contract'
import { migrations } from './schema'
import { change } from './server'
import { readDraft, readState } from './store'

const plugin = definePlugin({
  name: 'jadwal',
  after: ['auth', 'settings'],
  migrations,
  rpc: {
    jadwalState: read(({ sql }: RpcContext, term: number | null) => readState(sql, term)),
    jadwalDraft: read(({ sql }: RpcContext, id: number) => readDraft(sql, id)),
    jadwalChange: write(({ storage }: RpcContext, actor: number, term: number | null, name: Change, input: Input<Change>) => change(storage, actor, term, name, input)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
