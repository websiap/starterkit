// The connection to the model (settings.ts, section "AI"). The Chat object (features/meals/chat.ts) reads it at the
// start of every turn, so a change in /admin/settings applies to the next message.
import { definePlugin, read, type RpcOf } from '@/server/plugin'
import * as ai from './server'

const plugin = definePlugin({
  name: 'ai',
  after: ['settings'],
  rpc: {
    /** The AI connection settings, with the API key decrypted. Called by the Chat object only; no route returns it. */
    aiConfig: read(({ storage, env }) => ai.aiConfig(storage, env)),
  },
})
export default plugin

declare module '@/server/db' { interface Db extends RpcOf<typeof plugin> {} }
