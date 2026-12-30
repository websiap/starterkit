import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as oauth from './oauth'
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
    {
      // The authorization-code flow (docs/mcp/SPEC.md 7). A consent is the page a signed-in user approves or denies,
      // bound to that browser session; approving turns it into a code, exchanged once for tokens. Nonce and code are
      // stored as hashes. Rows live minutes and a restore never brings them back. No client table: the presets are
      // the registration (docs/mcp/PLAN.md, Task 4 log).
      name: 'mcp_0002_oauth',
      sql: `CREATE TABLE mcp_consents (
    nonce_hash TEXT PRIMARY KEY CHECK(length(nonce_hash) = 64),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    session_hash TEXT NOT NULL CHECK(length(session_hash) = 64),
    client_id TEXT NOT NULL CHECK(length(client_id) BETWEEN 1 AND 512),
    redirect_uri TEXT NOT NULL CHECK(length(redirect_uri) BETWEEN 1 AND 512),
    scopes TEXT NOT NULL CHECK(length(scopes) BETWEEN 1 AND 64),
    state TEXT CHECK(state IS NULL OR length(state) <= 512),
    code_challenge TEXT NOT NULL CHECK(length(code_challenge) = 43),
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX mcp_consents_expiry ON mcp_consents(expires_at);
  CREATE TABLE mcp_codes (
    code_hash TEXT PRIMARY KEY CHECK(length(code_hash) = 64),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    client_id TEXT NOT NULL CHECK(length(client_id) BETWEEN 1 AND 512),
    redirect_uri TEXT NOT NULL CHECK(length(redirect_uri) BETWEEN 1 AND 512),
    resource TEXT NOT NULL CHECK(length(resource) BETWEEN 1 AND 512),
    scopes TEXT NOT NULL CHECK(length(scopes) BETWEEN 1 AND 64),
    code_challenge TEXT NOT NULL CHECK(length(code_challenge) = 43),
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX mcp_codes_expiry ON mcp_codes(expires_at);`,
    },
    {
      name: 'mcp_0003_native_clients',
      sql: `CREATE TABLE mcp_native_clients (
    client_id TEXT PRIMARY KEY CHECK(length(client_id) BETWEEN 1 AND 512),
    redirect_uris TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX mcp_native_clients_expiry ON mcp_native_clients(expires_at);`,
    },
    {
      // What the user called a manual token; '' for one without a name (every older one) and for OAuth grants.
      name: 'mcp_0004_token_names',
      sql: `ALTER TABLE mcp_grants ADD COLUMN name TEXT NOT NULL DEFAULT '' CHECK(length(name) <= 60);`,
    },
  ],
  rowlessTables: ['mcp_grants', 'mcp_access_tokens', 'mcp_refresh_tokens', 'mcp_consents', 'mcp_codes', 'mcp_native_clients'],
  rpc: {
    // A read: it writes nothing, so MCP calls never wait for a backup. The Worker calls it for every MCP request.
    mcpAuthenticate: read(({ sql, state }: RpcContext, token: unknown) => mcp.authenticate(sql, state, token)),
    mcpListConnections: read(({ sql }: RpcContext, userId: number) => mcp.listConnections(sql, userId)),
    mcpCreateManualToken: write(({ storage }: RpcContext, userId: number, input: Parameters<typeof mcp.createManualToken>[2]) => mcp.createManualToken(storage, userId, input)),
    mcpRevokeConnection: write(({ sql }: RpcContext, userId: number, id: number) => mcp.revokeConnection(sql, userId, id)),
    mcpRevokeAll: write(({ storage }: RpcContext, token: string | null) => mcp.revokeAll(storage, token)),
    // The OAuth endpoints (src/features/mcp/http.tsx). Each writes (consents, codes, grants), so each takes the backup
    // lock. `ip` is the Worker's `CF-Connecting-IP` for the per-IP ceiling; `token` is the browser's session cookie.
    mcpMetadata: read(({ sql }: RpcContext) => oauth.metadata(sql)),
    mcpRegister: write(({ storage, state }: RpcContext, ip: string, body: unknown) => oauth.registerClient(storage, state, ip, body)),
    mcpAuthorize: write(({ storage, state }: RpcContext, ip: string, token: string | null, query: string) => oauth.beginAuthorization(storage, state, ip, token, query)),
    mcpDecide: write(({ storage }: RpcContext, token: string | null, nonce: unknown, approve: boolean) => oauth.decideAuthorization(storage, token, nonce, approve)),
    mcpToken: write(({ storage, state }: RpcContext, ip: string, params: Record<string, string>) => oauth.tokenRequest(storage, state, ip, params)),
    mcpRevokeToken: write(({ storage, state }: RpcContext, ip: string, token: unknown, clientId: unknown) => oauth.revokeToken(storage, state, ip, token, clientId)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
