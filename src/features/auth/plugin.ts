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
    {
      name: 'auth_0001_google_login',
      sql: `CREATE TABLE auth_google_identities (
    sub TEXT PRIMARY KEY CHECK(length(sub) BETWEEN 1 AND 255),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE
  );
  CREATE INDEX auth_google_identities_user ON auth_google_identities(user_id);
  CREATE TABLE auth_google_flows (
    state_hash TEXT PRIMARY KEY CHECK(length(state_hash) = 64),
    browser_hash TEXT NOT NULL CHECK(length(browser_hash) = 64),
    verifier TEXT NOT NULL,
    next TEXT NOT NULL,
    expires_at INTEGER NOT NULL
  );
  CREATE INDEX auth_google_flows_expiry ON auth_google_flows(expires_at);`,
    },
    {
      name: 'auth_0002_display_name',
      sql: "ALTER TABLE users ADD COLUMN display_name TEXT NOT NULL DEFAULT '' CHECK(length(display_name) <= 200);",
    },
    {
      name: 'auth_0003_profile',
      sql: `ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT '' CHECK(length(avatar_url) <= 2048);
  ALTER TABLE users ADD COLUMN display_name_custom INTEGER NOT NULL DEFAULT 0 CHECK(display_name_custom IN (0, 1));`,
    },
    {
      name: 'auth_0004_profile_email',
      sql: "ALTER TABLE users ADD COLUMN profile_email TEXT NOT NULL DEFAULT '' CHECK(length(profile_email) <= 254);",
    },
    {
      // Admin recovery codes already used (ADMIN_RECOVERY_CODE): their SHA-256 only, so a code works once.
      name: 'auth_0005_recovery_codes',
      sql: `CREATE TABLE auth_recovery_codes (
    code_hash TEXT PRIMARY KEY CHECK(length(code_hash) = 64),
    used_at INTEGER NOT NULL
  );`,
    },
    {
      // Addresses an account proved it can read, for ProjectConfig `accountPerEmail`: apart from users.profile_email,
      // which also holds addresses Google is not the authority for. `google`: only Google says so.
      name: 'auth_0006_verified_emails',
      sql: `CREATE TABLE auth_verified_emails (
    email TEXT NOT NULL CHECK(length(email) BETWEEN 3 AND 254),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    google INTEGER NOT NULL CHECK(google IN (0, 1)),
    PRIMARY KEY (email, user_id)
  );
  CREATE INDEX auth_verified_emails_user ON auth_verified_emails(user_id);`,
    },
    {
      // Member accounts an admin added by their Google email: the first Google login with it takes the account over and
      // deletes the row (googleLogin in ./server.ts).
      name: 'auth_0007_google_waiting',
      sql: `CREATE TABLE auth_google_waiting (
    email TEXT PRIMARY KEY CHECK(length(email) BETWEEN 3 AND 254),
    user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE
  );`,
    },
  ],
  rpc: {
    authStatus: read(({ storage, env }: RpcContext, token: string | null) => auth.authStatus(storage, token, !!env.SETUP_CODE)),
    authRenewSession: write(({ storage }: RpcContext, token: string | null) => auth.renewSession(storage, token)),
    authGoogleConfig: read(({ storage, env }: RpcContext) => auth.googleConfig(storage, env)),
    register: write(({ storage, env }: RpcContext, username: unknown, password: unknown, clientKey: unknown, setupCode?: unknown) => auth.register(storage, env.AUTH_PEPPER, username, password, clientKey, { expected: env.SETUP_CODE, given: setupCode })),
    login: write(({ storage, env }: RpcContext, username: unknown, password: unknown, clientKey: unknown) => auth.login(storage, env.AUTH_PEPPER, username, password, clientKey)),
    authGoogleStart: write(({ storage }: RpcContext, browser: string, verifier: string, next: string, clientKey: unknown) => auth.googleStart(storage, browser, verifier, next, clientKey)),
    authGoogleConsume: write(({ storage }: RpcContext, state: string, browser: string) => auth.googleConsume(storage, state, browser)),
    authGoogleLogin: write(({ storage }: RpcContext, sub: unknown, email: unknown, name?: unknown, picture?: unknown, hd?: unknown) => auth.googleLogin(storage, sub, email, name, picture, hd)),
    authUpdateProfile: write(({ storage }: RpcContext, token: string | null, input: unknown) => auth.updateProfile(storage, token, input)),
    logout: write(({ storage }: RpcContext, token: string | null) => auth.logout(storage, token)),
    changePassword: write(({ storage, env }: RpcContext, token: string | null, currentPassword: unknown, newPassword: unknown) => auth.changePassword(storage, env.AUTH_PEPPER, token, currentPassword, newPassword)),
    listUsers: read(({ storage }: RpcContext, token: string | null, search: string) => auth.listUsers(storage, token, search)),
    userStats: read(({ storage }: RpcContext, token: string | null) => auth.userStats(storage, token)),
    createUser: write(({ storage, env }: RpcContext, token: string | null, input: unknown) => auth.createUser(storage, env.AUTH_PEPPER, token, input)),
    updateUser: write(({ storage, env }: RpcContext, token: string | null, id: unknown, input: unknown) => auth.updateUser(storage, env.AUTH_PEPPER, token, id, input)),
    deleteUser: write(({ storage }: RpcContext, token: string | null, id: unknown) => auth.deleteUser(storage, token, id)),
    authDeleteAccount: write(({ storage, env }: RpcContext, token: string | null, input: unknown) => auth.deleteOwnAccount(storage, env.AUTH_PEPPER, token, input)),
    authRecoveryAdmins: write(({ storage, env }: RpcContext, code: unknown, clientKey: unknown) => auth.recoveryAdmins(storage, env.ADMIN_RECOVERY_CODE, code, clientKey)),
    authRecover: write(({ storage, env }: RpcContext, code: unknown, clientKey: unknown, input: unknown) => auth.recoverWithCode(storage, env.AUTH_PEPPER, env.ADMIN_RECOVERY_CODE, code, clientKey, input)),
    recoverAdmin: write(({ storage, env }: RpcContext, username: unknown, password: unknown) => auth.recoverAdmin(storage, env.AUTH_PEPPER, username, password)),
  },
  rowlessTables: ['auth_sessions', 'auth_attempts', 'auth_google_flows'],
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
