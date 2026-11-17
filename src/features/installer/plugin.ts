import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { InstallationRecord } from './contract'
import * as installer from './server'

// The web installer (docs/decisions/0002-web-installer.md): the landing page at `/`, the installer at /app/pasang,
// the Cloudflare API relay, the release catalog, the probe of an installed app, and each member's installations
// (metadata only: never a token or a secret).
const plugin = definePlugin({
  name: 'installer',
  after: ['auth'],
  migrations: [
    {
      name: 'installer_0001_installations',
      sql: `CREATE TABLE installer_installations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    account_id TEXT NOT NULL CHECK(length(account_id) = 32),
    account_name TEXT NOT NULL CHECK(length(account_name) <= 200),
    worker_name TEXT NOT NULL CHECK(length(worker_name) BETWEEN 1 AND 63),
    usecase TEXT NOT NULL CHECK(length(usecase) BETWEEN 1 AND 63),
    version TEXT NOT NULL CHECK(length(version) BETWEEN 5 AND 32),
    host TEXT NOT NULL CHECK(length(host) <= 253),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    UNIQUE (account_id, worker_name)
  );
  CREATE INDEX installer_installations_user ON installer_installations(user_id, updated_at DESC);`,
    },
  ],
  rpc: {
    installerRecordInstallation: write(({ sql }: RpcContext, userId: number, record: InstallationRecord) => installer.recordInstallation(sql, userId, record)),
    installerListInstallations: read(({ sql }: RpcContext, userId: number) => installer.listInstallations(sql, userId)),
    installerForgetInstallation: write(({ sql }: RpcContext, userId: number, id: number) => installer.forgetInstallation(sql, userId, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
