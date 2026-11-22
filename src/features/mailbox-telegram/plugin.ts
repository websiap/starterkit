import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as telegram from './server'
import type { TelegramChanges } from './server'

// Forwards every stored message to one Telegram chat (docs/mailbox/SPEC.md "Telegram"). No tables: the bot token is a
// secret setting, the chat id a plain one, all hidden from the starter's form and saved by `mailboxTelegramSave` from
// /admin/telegram. Which messages go is chosen in the rules (mailbox-rules): the mailbox's email handler calls
// `forwardEmail` (telegram.ts) after a message is stored, when the matching rule asks for it and this plugin is enabled.
const plugin = definePlugin({
  name: 'mailbox-telegram',
  after: ['mailbox', 'mailbox-rules'],
  rpc: {
    mailboxTelegramStatus: read(({ storage, env }: RpcContext) => telegram.status(storage, env)),
    mailboxTelegramSave: write(({ storage, env }: RpcContext, actorId: number, changes: TelegramChanges) => telegram.save(storage, env, actorId, changes)),
    mailboxTelegramTarget: read(({ storage, env }: RpcContext, requireEnabled: boolean) => telegram.target(storage, env, requireEnabled)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
