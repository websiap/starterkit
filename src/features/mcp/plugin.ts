import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as mcp from './server'

// Optional MCP access to a user's data, by delegation (docs/mcp/SPEC.md). Off until an admin enables it in Settings.
const plugin = definePlugin({
  name: 'mcp',
  after: ['auth', 'settings'],
  migrations: [
    {
      // Grants and tokens are operational identities: all three tables are short-lived and a restore never brings them back.
      // Times are milliseconds since the epoch; tokens are stored as SHA-256 hashes only.
      name: 'mcp_0001_grants',
      sql: `CREATE TABLE mcp_grants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id TEXT NOT NULL CHECK(length(client_id) BETWEEN 1 AND 512),
    resource TEXT NOT NULL CHECK(length(resource) BETWEEN 1 AND 512),
    scopes TEXT NOT NULL CHECK(length(scopes) BETWEEN 1 AND 64),
    config_fp TEXT NOT NULL CHECK(length(config_fp) = 64),
    user_fp TEXT NOT NULL CHECK(length(user_fp) = 64),
    created_at INTEGER NOT NULL,
    idle_expires_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL,
    revoked_at INTEGER,
    last_refreshed_at INTEGER NOT NULL
  );
  CREATE INDEX mcp_grants_user ON mcp_grants(user_id, id);
  CREATE INDEX mcp_grants_expiry ON mcp_grants(expires_at);
  CREATE TABLE mcp_access_tokens (
    token_hash TEXT PRIMARY KEY CHECK(length(token_hash) = 64),
    grant_id INTEGER NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX mcp_access_tokens_grant ON mcp_access_tokens(grant_id);
  CREATE INDEX mcp_access_tokens_expiry ON mcp_access_tokens(expires_at);
  CREATE TABLE mcp_refresh_tokens (
    token_hash TEXT PRIMARY KEY CHECK(length(token_hash) = 64),
    grant_id INTEGER NOT NULL REFERENCES mcp_grants(id) ON DELETE CASCADE,
    consumed_at INTEGER,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX mcp_refresh_tokens_grant ON mcp_refresh_tokens(grant_id);`,
    },
  ],
  rowlessTables: ['mcp_grants', 'mcp_access_tokens', 'mcp_refresh_tokens'],
  rpc: {
    // A read: it writes nothing, so MCP calls never wait for a backup. The Worker calls it for every MCP request.
    mcpAuthenticate: read(({ sql, state }: RpcContext, token: unknown) => mcp.authenticate(sql, state, token)),
    mcpListConnections: read(({ sql }: RpcContext, userId: number) => mcp.listConnections(sql, userId)),
    mcpRevokeConnection: write(({ sql }: RpcContext, userId: number, id: number) => mcp.revokeConnection(sql, userId, id)),
    mcpRevokeAll: write(({ storage }: RpcContext, token: string | null) => mcp.revokeAll(storage, token)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
