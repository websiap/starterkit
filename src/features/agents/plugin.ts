// Beszel agent WebSocket hub plugin.
// Exposes /api/beszel/agent-connect under serverApi (own X-Token + X-Beszel validation),
// signs tokens inside Db using the encrypted hub key, and hands upgrades to AgentHub.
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
    {
      name: 'agents_0002_systems',
      sql: `DROP TABLE IF EXISTS agents_systems;
  DROP TABLE IF EXISTS agents_hub_keys;

  CREATE TABLE agents_hub_keys (
    id INTEGER PRIMARY KEY CHECK(id = 1),
    private_key_encrypted TEXT NOT NULL,
    public_key_ssh TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE agents_systems (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 100),
    token_hash TEXT NOT NULL UNIQUE,
    fingerprint TEXT,
    hostname TEXT,
    os_name TEXT,
    arch TEXT,
    cores INTEGER,
    threads INTEGER,
    memory_total INTEGER,
    agent_version TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'up', 'down')),
    last_seen_at TEXT,
    down_since TEXT,
    created_at TEXT NOT NULL
  );`,
    },
    {
      name: 'agents_0003_history',
      sql: `CREATE TABLE agents_history (
    system_id INTEGER NOT NULL REFERENCES agents_systems(id) ON DELETE CASCADE,
    bucket INTEGER NOT NULL,
    cpu REAL NOT NULL,
    mem REAL NOT NULL,
    dsk REAL NOT NULL,
    tx INTEGER NOT NULL,
    rx INTEGER NOT NULL,
    load1 REAL NOT NULL,
    samples INTEGER NOT NULL CHECK(samples > 0),
    PRIMARY KEY (system_id, bucket)
  ) WITHOUT ROWID;`,
    },
    {
      name: 'agents_0004_alert_state',
      sql: `CREATE TABLE agents_alert_state (
    system_id INTEGER NOT NULL REFERENCES agents_systems(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('down', 'cpu', 'mem', 'disk')),
    active INTEGER NOT NULL DEFAULT 0 CHECK (active IN (0, 1)),
    since TEXT,
    PRIMARY KEY (system_id, kind)
  ) WITHOUT ROWID;`,
    },
  ],
  rowlessTables: ['agents_history'],
  serverApi: { prefix: '/api/beszel' },
  rpc: {
    agentsPublicKey: read(({ sql }: RpcContext) => agents.getPublicKey(sql)),
    agentsEnsureHubKey: write(({ storage, env }: RpcContext) => agents.ensureHubKey(storage, env)),
    agentsSignToken: read(({ sql, env }: RpcContext, token: string) => agents.signToken(sql, env, token)),
    agentsCreateSystem: write(({ storage, env }: RpcContext, name: string, tokenHash: string) =>
      agents.createSystem(storage, env, name, tokenHash)),
    agentsRenameSystem: write(({ sql }: RpcContext, id: number, name: string) =>
      agents.renameSystem(sql, id, name)),
    agentsRotateToken: write(({ storage, env }: RpcContext, id: number, newTokenHash: string) =>
      agents.rotateToken(storage, env, id, newTokenHash)),
    agentsFindSystemByTokenHash: read(({ sql }: RpcContext, tokenHash: string) =>
      agents.findSystemByTokenHash(sql, tokenHash)),
    agentsFindSystemById: read(({ sql }: RpcContext, id: number) =>
      agents.findSystemById(sql, id)),
    agentsListSystems: read(({ sql }: RpcContext) => agents.listSystems(sql)),
    agentsListUpSystems: read(({ sql }: RpcContext) => agents.listUpSystems(sql)),
    agentsRecordHandshake: write((
      { sql }: RpcContext,
      tokenHash: string,
      info: agents.HandshakeInfo,
    ) => agents.recordHandshake(sql, tokenHash, info)),
    agentsUpdateSystemFacts: write((
      { sql }: RpcContext,
      systemId: number,
      facts: agents.SystemFacts,
    ) => agents.updateSystemFacts(sql, systemId, facts)),
    agentsMarkSystemsDown: write((
      { sql }: RpcContext,
      entries: agents.DownReport[],
      downSinceIso?: string,
    ) => agents.markSystemsDown(sql, entries, downSinceIso)),
    agentsMarkSystemUp: write((
      { sql }: RpcContext,
      systemId: number,
      atIso?: string,
    ) => agents.markSystemUp(sql, systemId, atIso)),
    agentsResetFingerprint: write(({ sql }: RpcContext, id: number) =>
      agents.resetFingerprint(sql, id)),
    agentsDeleteSystem: write(({ sql }: RpcContext, id: number) =>
      agents.deleteSystem(sql, id)),
    agentsFlushHistory: write((
      { storage }: RpcContext,
      rows: import('./contract').HistoryFlushRow[],
      lastSeenEntries: agents.DownReport[],
      purgeBeforeBucket: number | null,
    ) => agents.flushHistory(storage, rows, lastSeenEntries, purgeBeforeBucket)),
    agentsGetHistory: read((
      { sql }: RpcContext,
      systemId: number,
      range: import('./contract').HistoryRange,
      nowEpochSec?: number,
    ) => agents.getHistory(sql, systemId, range, nowEpochSec)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
