import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as settings from './server'

// Admin > Settings, and the settings every feature declares in its settings.ts. A project cannot disable it.
const plugin = definePlugin({
  name: 'settings',
  required: true,
  after: ['auth'],
  migrations: [
    // One row per saved key. `value` is JSON. A missing row means the default from the declaration.
    // Named before plugins existed; databases have recorded it. New ones: `settings_0001_*`.
    {
      name: '0004_settings',
      sql: `CREATE TABLE settings (
    key TEXT PRIMARY KEY CHECK(length(key) BETWEEN 3 AND 100),
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL
  );`,
    },
  ],
  rpc: {
    adminSettings: read(({ storage, env }: RpcContext, token: string | null) => settings.adminSettings(storage, env, token)),
    saveSettings: write(({ storage, env }: RpcContext, token: string | null, sectionId: string, changes: unknown, password?: unknown) => settings.saveSettings(storage, env, token, sectionId, changes, undefined, password)),
    publicSettings: read(({ sql }: RpcContext) => settings.publicSettings(sql)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
