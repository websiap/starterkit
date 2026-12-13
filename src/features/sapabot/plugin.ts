import { definePlugin, read, type RpcOf } from '@/server/plugin'
import { migrations } from './schema'
import * as sapabot from './server'

const plugin = definePlugin({
  name: 'sapabot',
  after: ['auth'],
  migrations,
  rowlessTables: ['sb_rate'],
  rpc: {
    sapabotStatus: read(ctx => sapabot.getStatus(ctx)),
    sapabotAiConfig: read(ctx => sapabot.getAiConfig(ctx)),
    sapabotAgentBehavior: read(({ sql }) => sapabot.getAgentBehavior(sql)),
  },
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
