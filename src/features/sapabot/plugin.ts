import { definePlugin, read, type RpcOf } from '@/server/plugin'
import * as sapabot from './server'

const plugin = definePlugin({
  name: 'sapabot',
  after: ['auth'],
  migrations: [],
  rpc: {
    sapabotStatus: read(() => sapabot.getStatus()),
  },
})

export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
