// Servers: enrollment of agents, who may reach which server, and the status the relay reports
// (docs/server-manager/SPEC.md). Terminal bytes never come here: they go through the ServerRelay object (relay.ts).
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { AgentHello, HistoryDeleteRange, SessionEnd } from './contract'
import * as servers from './server'
import * as sessions from './sessions'
import * as access from './access'
import * as recordings from './recordings'
import * as updates from './updates'
import { bookPurge, purgeRecordings } from './recordings'
import { relayOf } from './relay-client'
import type { AgentUpdateStatus } from './contract'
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
    {
      // Terminal sessions are kept after their server or user is deleted (audit): names are copied.
      // A session is pending (started_at NULL) until its WebSocket claims it.
      name: 'servers_0002_sessions',
      sql: `CREATE TABLE srv_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER REFERENCES srv_servers(id) ON DELETE SET NULL,
    server_name TEXT NOT NULL,
    user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
    user_name TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    started_at TEXT,
    ended_at TEXT,
    end_reason TEXT CHECK(end_reason IN ('exit', 'closed', 'idle', 'max', 'forced', 'agent_lost'))
  );
  CREATE INDEX srv_sessions_server ON srv_sessions(server_id, ended_at);
  CREATE INDEX srv_sessions_user ON srv_sessions(user_id);
  CREATE TABLE srv_reauth (
    session_hash TEXT PRIMARY KEY REFERENCES auth_sessions(token_hash) ON DELETE CASCADE,
    until INTEGER NOT NULL
  );`,
    },
    {
      // Who gave or took root access, kept after the server or the people are deleted (names are copied).
      // recording_purged: the session's recording in R2 was deleted after RECORDING_DAYS.
      name: 'servers_0003_audit',
      sql: `CREATE TABLE srv_access_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER REFERENCES srv_servers(id) ON DELETE SET NULL,
    server_name TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('grant', 'revoke')),
    user_name TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    at TEXT NOT NULL
  );
  CREATE INDEX srv_access_log_server ON srv_access_log(server_id, id);
  ALTER TABLE srv_sessions ADD COLUMN recording_purged INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX srv_sessions_purge ON srv_sessions(recording_purged, ended_at);`,
    },
    {
      // Hash of the login session that opened the terminal: when that ends, the terminal ends (sessions.ts, HAS_RIGHTS).
      // Terminals still running from before this column have none, so they end.
      name: 'servers_0004_login',
      sql: 'ALTER TABLE srv_sessions ADD COLUMN login_hash TEXT;',
    },
    {
      // Per-grant Linux account (existing grants and sessions stay `root`), privileged group warning cached on the grant,
      // and access log account + `change` action.
      name: 'servers_0005_linux_user',
      sql: `ALTER TABLE srv_grants ADD COLUMN linux_user TEXT NOT NULL DEFAULT 'root'
    CHECK(length(linux_user) BETWEEN 1 AND 32 AND linux_user GLOB '[a-z_]*' AND linux_user NOT GLOB '*[^a-z0-9_-]*');
  ALTER TABLE srv_grants ADD COLUMN privileged_groups TEXT;
  ALTER TABLE srv_sessions ADD COLUMN linux_user TEXT NOT NULL DEFAULT 'root'
    CHECK(length(linux_user) BETWEEN 1 AND 32 AND linux_user GLOB '[a-z_]*' AND linux_user NOT GLOB '*[^a-z0-9_-]*');
  CREATE TABLE srv_access_log_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER REFERENCES srv_servers(id) ON DELETE SET NULL,
    server_name TEXT NOT NULL,
    action TEXT NOT NULL CHECK(action IN ('grant', 'revoke', 'change')),
    user_name TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    linux_user TEXT NOT NULL DEFAULT 'root',
    at TEXT NOT NULL
  );
  INSERT INTO srv_access_log_new (id, server_id, server_name, action, user_name, actor_name, linux_user, at)
  SELECT id, server_id, server_name, action, user_name, actor_name, 'root', at FROM srv_access_log;
  DROP TABLE srv_access_log;
  ALTER TABLE srv_access_log_new RENAME TO srv_access_log;
  CREATE INDEX srv_access_log_server ON srv_access_log(server_id, id);`,
    },
    {
      // Per-server agent update log and concurrency lock (updates.ts).
      name: 'servers_0006_agent_updates',
      sql: `CREATE TABLE srv_agent_updates (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER REFERENCES srv_servers(id) ON DELETE SET NULL,
    server_name TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    from_version TEXT NOT NULL,
    to_version TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('requested', 'restarting', 'succeeded', 'failed')),
    error TEXT,
    started_at TEXT NOT NULL,
    finished_at TEXT
  );
  CREATE INDEX srv_agent_updates_server ON srv_agent_updates(server_id, id);`,
    },
    {
      // Pending credential for reinstalls: the old secret stays valid until the new agent connects and promotes it
      // (no expiry, so a reboot after a half-finished install never locks the agent out).
      name: 'servers_0007_pending_secret',
      sql: 'ALTER TABLE srv_servers ADD COLUMN pending_secret_hash TEXT;',
    },
    {
      // Admin deletions of session history: immutable audit log (kept in backups, never deletable in app)
      // and durable R2 deletion queue drained by the existing alarm (recordings.ts).
      name: 'servers_0008_session_deletion',
      sql: `CREATE TABLE srv_history_deletions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    server_id INTEGER REFERENCES srv_servers(id) ON DELETE SET NULL,
    server_name TEXT NOT NULL,
    actor_name TEXT NOT NULL,
    at TEXT NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('single', 'bulk')),
    range_days INTEGER CHECK(range_days IS NULL OR range_days IN (7, 30, 90)),
    deleted_count INTEGER NOT NULL CHECK(deleted_count >= 1),
    target_user_name TEXT,
    target_started_at TEXT
  );
  CREATE INDEX srv_history_deletions_server ON srv_history_deletions(server_id, id);
  CREATE TABLE srv_recording_deletes (
    session_id INTEGER PRIMARY KEY,
    queued_at INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    next_at INTEGER NOT NULL,
    clean_after INTEGER,
    last_error TEXT
  );
  CREATE INDEX srv_recording_deletes_next ON srv_recording_deletes(next_at, session_id);`,
    },
  ],
  // Enrollment tokens (15 minutes) and password confirmations (10 minutes, tied to login sessions, which backups
  // leave out too): a restored backup has no use for them.
  rowlessTables: ['srv_enroll_tokens', 'srv_reauth'],
  // The agent calls these with its own credentials (a one-time token, then its secret), not a browser session.
  serverApi: { prefix: '/api/agent' },
  // The daily purge of old recordings (recordings.ts).
  init: bookPurge,
  alarm: purgeRecordings,
  // Closes the terminals of whoever just lost the right to them, whatever write took it. Not awaited: the relay reports
  // back through a write, which waits for the lock held here. When a call fails, the next write or the relay's own
  // check (relay.ts, `endRevoked`) finds the session again.
  afterWrite: ({ sql, state, env }: RpcContext) => {
    for (const [serverId, ids] of sessions.revokedSessions(sql)) {
      state.waitUntil(relayOf(env, serverId).closeSessions(ids, true).catch(error => console.error('servers: terminals not closed', serverId, error)))
    }
  },
  rpc: {
    serversList: read(({ sql }: RpcContext, viewer: Viewer) => servers.listServers(sql, viewer)),
    serversCreate: write(({ sql }: RpcContext, name: string, tokenHash: string, expiresAt: number) => servers.createServer(sql, name, tokenHash, expiresAt)),
    serversRename: write(({ sql }: RpcContext, id: number, name: string) => servers.renameServer(sql, id, name)),
    serversCheckUninstall: read(({ sql }: RpcContext, id: number) => servers.checkUninstall(sql, id)),
    serversDelete: write(({ sql }: RpcContext, id: number) => servers.deleteServer(sql, id)),
    serversNewToken: write(({ sql }: RpcContext, id: number, tokenHash: string, expiresAt: number) => servers.newEnrollToken(sql, id, tokenHash, expiresAt)),
    serversEnroll: write(({ sql }: RpcContext, tokenHash: string, secretHash: string) => servers.enroll(sql, tokenHash, secretHash)),
    serversConnectAgent: write(({ sql }: RpcContext, id: number, secretHash: string) => servers.connectAgent(sql, id, secretHash)),
    serversAgentSeen: write(({ sql }: RpcContext, id: number, hello: AgentHello | null, kept?: number[]) => servers.agentSeen(sql, id, hello, kept)),
    serversGet: read(({ sql }: RpcContext, viewer: Viewer, id: number) => servers.getServer(sql, viewer, id)),
    serversOpenSessions: read(({ sql }: RpcContext, viewer: Viewer, id: number) => sessions.openSessions(sql, viewer, id)),
    serversIsOpenSession: read(({ sql }: RpcContext, serverId: number, sessionId: number) => sessions.isOpenSession(sql, serverId, sessionId)),
    serversConfirmPassword: write(({ storage, env }: RpcContext, token: string | null, password: unknown) => sessions.confirmPassword(storage, env.AUTH_PEPPER, token, password)),
    serversReauth: read(({ storage }: RpcContext, token: string | null) => sessions.reauthStatus(storage, token)),
    serversCreateSession: write(({ storage }: RpcContext, token: string | null, viewer: Viewer, serverId: number) => sessions.createSession(storage, token, viewer, serverId)),
    serversStartSession: write(({ storage }: RpcContext, token: string | null, viewer: Viewer, serverId: number, sessionId: number) => sessions.startSession(storage, token, viewer, serverId, sessionId)),
    serversResumeLogin: read(({ storage }: RpcContext, token: string | null, viewer: Viewer, serverId: number) => sessions.resumeLogin(storage, token, viewer, serverId)),
    serversResumeSession: read(({ storage }: RpcContext, token: string | null, viewer: Viewer, serverId: number, sessionId: number) => sessions.resumeSession(storage, token, viewer, serverId, sessionId)),
    serversWithoutRights: read(({ sql }: RpcContext, ids: number[]) => sessions.withoutRights(sql, ids)),
    serversAccess: read(({ sql }: RpcContext, serverId: number) => access.serverAccess(sql, serverId)),
    serversGrant: write(({ sql }: RpcContext, actorId: number, serverId: number, body: unknown) => access.grant(sql, { id: actorId }, serverId, body)),
    serversChangeGrant: write(({ sql }: RpcContext, actorId: number, serverId: number, userId: number, body: unknown) => access.changeGrant(sql, { id: actorId }, serverId, userId, body)),
    serversRevoke: write(({ sql }: RpcContext, actorId: number, serverId: number, userId: number) => access.revoke(sql, { id: actorId }, serverId, userId)),
    serversSessionGroups: write(({ sql }: RpcContext, sessionId: number, groups: string[]) => access.recordPrivilegedGroups(sql, sessionId, groups)),
    serversUpdates: read(({ sql }: RpcContext, serverId: number) => updates.listUpdates(sql, serverId)),
    serversRequestUpdate: write(({ sql }: RpcContext, actorId: number, serverId: number, fromVersion: string, toVersion: string) =>
      updates.requestUpdate(sql, actorId, serverId, fromVersion, toVersion)),
    serversReportUpdate: write(({ sql }: RpcContext, serverId: number, status: AgentUpdateStatus, error: string | null, toVersion?: string, expectedId?: number) =>
      updates.reportUpdate(sql, serverId, status, error, toVersion, expectedId)),
    serversHistory: read(({ sql }: RpcContext, viewer: Viewer, serverId: number) => recordings.sessionHistory(sql, viewer, serverId)),
    serversDeletedHistory: read(({ sql }: RpcContext) => recordings.deletedHistory(sql)),
    serversRecording: read(({ sql }: RpcContext, viewer: Viewer, serverId: number | null, sessionId: number) => recordings.recordingOf(sql, viewer, serverId, sessionId)),
    serversHistoryDeletions: read(({ sql }: RpcContext, serverId: number | null) => recordings.historyDeletions(sql, serverId)),
    serversPreviewDeleteHistory: read(({ sql }: RpcContext, serverId: number | null, range: HistoryDeleteRange) => recordings.previewDeleteHistory(sql, serverId, range)),
    serversDeleteSession: write((ctx: RpcContext, token: string | null, actorId: number, serverId: number | null, sessionId: number) =>
      recordings.deleteOneSession(ctx, token, actorId, serverId, sessionId)),
    serversDeleteHistory: write((ctx: RpcContext, token: string | null, actorId: number, serverId: number | null, range: HistoryDeleteRange) =>
      recordings.deleteHistoryBulk(ctx, token, actorId, serverId, range)),
    serversEndSessions: write(({ sql }: RpcContext, ids: number[], reason: SessionEnd) => sessions.endSessions(sql, ids, reason)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
