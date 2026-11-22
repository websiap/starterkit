import { definePlugin, read, type RpcContext, type RpcOf } from '@/server/plugin'
import * as telegram from './server'

// Forwards every stored message to one Telegram chat (docs/mailbox/SPEC.md "Telegram"). No tables: the bot token is a
// secret setting, the chat id a plain one. The mailbox's email handler calls `forwardEmail` (telegram.ts) after a
// message is stored, while this plugin is enabled.
const plugin = definePlugin({
  name: 'mailbox-telegram',
  after: ['mailbox'],
  rpc: {
    mailboxTelegramStatus: read(({ storage, env }: RpcContext) => telegram.status(storage, env)),
    mailboxTelegramTarget: read(({ storage, env }: RpcContext, requireEnabled: boolean) => telegram.target(storage, env, requireEnabled)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
