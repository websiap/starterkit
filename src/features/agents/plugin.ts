// Beszel agent WebSocket spike plugin.
// Exposes /api/beszel/agent-connect under serverApi (own X-Token + X-Beszel validation)
// and hands authenticated upgrades to the AgentRelay Durable Object.
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as agents from './server'

const plugin = definePlugin({
  name: 'agents',
  after: ['auth'],
  migrations: [
    {
      name: 'agents_0001_spike',
      sql: `CREATE TABLE agents_hub_keys (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    private_key_pkcs8 TEXT NOT NULL,
    public_key_ssh TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE agents_systems (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    token_hash TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
    fingerprint TEXT,
    hostname TEXT,
    port TEXT,
    agent_version TEXT,
    last_seen_at TEXT,
    created_at TEXT NOT NULL
  );`,
    },
  ],
  serverApi: { prefix: '/api/beszel' },
  rpc: {
    agentsGetHubKey: read(({ sql }: RpcContext) => agents.getHubKey(sql)),
    agentsSaveHubKeyIfMissing: write(({ sql }: RpcContext, privateKeyPkcs8: string, publicKeySsh: string) =>
      agents.saveHubKeyIfMissing(sql, privateKeyPkcs8, publicKeySsh)),
    agentsRegisterToken: write(({ sql }: RpcContext, tokenHash: string, name: string) =>
      agents.registerToken(sql, tokenHash, name)),
    agentsFindSystemByTokenHash: read(({ sql }: RpcContext, tokenHash: string) =>
      agents.findSystemByTokenHash(sql, tokenHash)),
    agentsListSystems: read(({ sql }: RpcContext) => agents.listSystems(sql)),
    agentsRecordFingerprint: write((
      { sql }: RpcContext,
      tokenHash: string,
      info: { fingerprint: string; hostname?: string; port?: string; name?: string; agentVersion: string },
    ) => agents.recordFingerprint(sql, tokenHash, info)),
    agentsDeleteSystem: write(({ sql }: RpcContext, id: number) => agents.deleteSystem(sql, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
