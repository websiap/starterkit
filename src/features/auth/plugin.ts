import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as auth from './server'

// Accounts and sessions. Every other feature relies on it, so a project cannot disable it.
const plugin = definePlugin({
  name: 'auth',
  required: true,
  // Named before plugins existed; databases have recorded them. New ones: `auth_0001_*`.
  migrations: [
    {
      name: '0001_auth',
      sql: `CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE CHECK(length(username) BETWEEN 3 AND 40 AND username NOT GLOB '*[^a-z0-9_-]*'),
    password_hash TEXT NOT NULL CHECK(length(password_hash) BETWEEN 1 AND 255),
    role TEXT NOT NULL CHECK(role IN ('admin', 'member')),
    must_change_password INTEGER NOT NULL DEFAULT 1 CHECK(must_change_password IN (0, 1)),
    active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1))
  );
  CREATE TABLE auth_sessions (
    token_hash TEXT PRIMARY KEY CHECK(length(token_hash) = 64),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX auth_sessions_user ON auth_sessions(user_id);
  CREATE INDEX auth_sessions_expiry ON auth_sessions(expires_at);
  CREATE TABLE auth_attempts (
    key TEXT PRIMARY KEY,
    attempts INTEGER NOT NULL CHECK(attempts > 0),
    reset_at INTEGER NOT NULL
  );
  CREATE INDEX auth_attempts_expiry ON auth_attempts(reset_at);`,
    },
    {
      // SQLite cannot add a column with a non-constant default, so existing accounts are backfilled with the migration time
      // and new accounts get their value from the INSERT statements in features/auth/server.ts.
      name: '0003_users_created_at',
      sql: `ALTER TABLE users ADD COLUMN created_at TEXT NOT NULL DEFAULT '';
  UPDATE users SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');`,
    },
  ],
  rpc: {
    authStatus: read(({ storage, env }: RpcContext, token: string | null) => auth.authStatus(storage, token, !!env.SETUP_CODE)),
    register: write(({ storage, env }: RpcContext, username: unknown, password: unknown, clientKey: unknown, setupCode?: unknown) => auth.register(storage, env.AUTH_PEPPER, username, password, clientKey, { expected: env.SETUP_CODE, given: setupCode })),
    login: write(({ storage, env }: RpcContext, username: unknown, password: unknown, clientKey: unknown) => auth.login(storage, env.AUTH_PEPPER, username, password, clientKey)),
    logout: write(({ storage }: RpcContext, token: string | null) => auth.logout(storage, token)),
    changePassword: write(({ storage, env }: RpcContext, token: string | null, currentPassword: unknown, newPassword: unknown) => auth.changePassword(storage, env.AUTH_PEPPER, token, currentPassword, newPassword)),
    listUsers: read(({ storage }: RpcContext, token: string | null, search: string) => auth.listUsers(storage, token, search)),
    userStats: read(({ storage }: RpcContext, token: string | null) => auth.userStats(storage, token)),
    createUser: write(({ storage, env }: RpcContext, token: string | null, input: unknown) => auth.createUser(storage, env.AUTH_PEPPER, token, input)),
    updateUser: write(({ storage, env }: RpcContext, token: string | null, id: unknown, input: unknown) => auth.updateUser(storage, env.AUTH_PEPPER, token, id, input)),
    deleteUser: write(({ storage }: RpcContext, token: string | null, id: unknown) => auth.deleteUser(storage, token, id)),
    recoverAdmin: write(({ storage, env }: RpcContext, username: unknown, password: unknown) => auth.recoverAdmin(storage, env.AUTH_PEPPER, username, password)),
  },
  rowlessTables: ['auth_sessions', 'auth_attempts'],
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
