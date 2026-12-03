// Servers: enrollment of agents, who may reach which server, and the status the relay reports
// (docs/server-manager/SPEC.md). Terminal bytes never come here: they go through the ServerRelay object (relay.ts).
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { AgentHello } from './contract'
import * as servers from './server'
import type { Viewer } from './server'

const plugin = definePlugin({
  name: 'servers',
  after: ['auth'],
  migrations: [
    {
      name: 'servers_0001_core',
      sql: `CREATE TABLE srv_servers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    secret_hash TEXT,
    online INTEGER NOT NULL DEFAULT 0,
    last_seen TEXT,
    hostname TEXT,
    os TEXT,
    arch TEXT,
    agent_version TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE srv_enroll_tokens (
    token_hash TEXT PRIMARY KEY,
    server_id INTEGER NOT NULL REFERENCES srv_servers(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX srv_enroll_tokens_server ON srv_enroll_tokens(server_id);
  CREATE TABLE srv_grants (
    server_id INTEGER NOT NULL REFERENCES srv_servers(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    granted_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (server_id, user_id)
  );
  CREATE INDEX srv_grants_user ON srv_grants(user_id);`,
    },
  ],
  // Enrollment tokens live 15 minutes: a restored backup has no use for them.
  rowlessTables: ['srv_enroll_tokens'],
  // The agent calls these with its own credentials (a one-time token, then its secret), not a browser session.
  serverApi: { prefix: '/api/agent' },
  rpc: {
    serversList: read(({ sql }: RpcContext, viewer: Viewer) => servers.listServers(sql, viewer)),
    serversCreate: write(({ sql }: RpcContext, name: string, tokenHash: string, expiresAt: number) => servers.createServer(sql, name, tokenHash, expiresAt)),
    serversRename: write(({ sql }: RpcContext, id: number, name: string) => servers.renameServer(sql, id, name)),
    serversDelete: write(({ sql }: RpcContext, id: number) => servers.deleteServer(sql, id)),
    serversNewToken: write(({ sql }: RpcContext, id: number, tokenHash: string, expiresAt: number) => servers.newEnrollToken(sql, id, tokenHash, expiresAt)),
    serversEnroll: write(({ sql }: RpcContext, tokenHash: string, secretHash: string) => servers.enroll(sql, tokenHash, secretHash)),
    serversAgentAllowed: read(({ sql }: RpcContext, id: number, secretHash: string) => servers.agentAllowed(sql, id, secretHash)),
    serversAgentSeen: write(({ sql }: RpcContext, id: number, hello: AgentHello | null) => servers.agentSeen(sql, id, hello)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
