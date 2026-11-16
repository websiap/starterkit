// Catat Bareng: one shared household expense book (docs/catatbareng). Its migration, its Durable Object RPC methods,
// and its WebSocket hooks. Logic lives in server.ts, access.ts, and realtime.ts; each entry only delegates. Writes
// run inside the backup write lock (src/server/plugin.ts).
import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { sessionHash } from '@/features/auth/server'
import * as expenses from './server'
import * as realtime from './realtime'
import { authorized, prepareReceiptDigest } from './access'

/** Writes of other plugins after which open sockets re-check their session or reload (sessions, accounts, settings). */
const NOTIFY_AFTER = new Set(['logout', 'changePassword', 'updateUser', 'deleteUser', 'recoverAdmin', 'saveSettings'])

const plugin = definePlugin({
  name: 'catatbareng',
  after: ['auth', 'settings'],
  migrations: [
    {
      name: 'catatbareng_0001_expenses',
      sql: `CREATE TABLE expense_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE CHECK(length(name) BETWEEN 1 AND 80),
    color TEXT NOT NULL CHECK(length(color) = 7),
    archived INTEGER NOT NULL DEFAULT 0 CHECK(archived IN (0, 1)),
    version INTEGER NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 9007199254740991)
  );
  CREATE TABLE expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 9007199254740991),
    date TEXT NOT NULL CHECK(length(date) = 10),
    note TEXT NOT NULL CHECK(length(note) <= 2000),
    category_id INTEGER REFERENCES expense_categories(id),
    version INTEGER NOT NULL DEFAULT 1 CHECK(version BETWEEN 1 AND 9007199254740991),
    created_by INTEGER NOT NULL,
    created_by_name TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX expenses_date ON expenses(date DESC, id DESC);
  CREATE TABLE expense_splits (
    expense_id INTEGER NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
    category_id INTEGER NOT NULL REFERENCES expense_categories(id),
    amount INTEGER NOT NULL CHECK(amount BETWEEN 1 AND 9007199254740991),
    PRIMARY KEY(expense_id, category_id)
  );
  CREATE TABLE expense_operations (
    operation_id TEXT PRIMARY KEY CHECK(length(operation_id) = 36),
    account_id INTEGER NOT NULL,
    expense_id INTEGER NOT NULL,
    payload_digest TEXT NOT NULL CHECK(length(payload_digest) = 64)
  );`,
    },
    {
      // Signup stays closed (src/project/settings.overrides.ts hides the setting, so it cannot be turned on again);
      // a value saved before that is removed once.
      name: 'catatbareng_0002_close_signup',
      sql: `DELETE FROM settings WHERE key = 'auth.publicSignup';`,
    },
  ],
  rpc: {
    catatbarengListExpenses: read(({ state, storage }: RpcContext, token: string | null, query: { start?: unknown; end?: unknown; accountId?: unknown }) =>
      authorized(state, storage, token, false, (id) => expenses.listExpenses(storage, id, query))),
    catatbarengGetExpense: read(({ state, storage }: RpcContext, token: string | null, id: unknown, accountId?: unknown) =>
      authorized(state, storage, token, false, (userId) => expenses.getExpense(storage, userId, id, accountId))),
    catatbarengCreateExpense: write(async ({ state, storage }: RpcContext, token: string | null, input: unknown) => {
      const digest = await prepareReceiptDigest(input)
      return authorized(state, storage, token, true, (id) => expenses.createExpense(storage, id, input, digest))
    }),
    catatbarengUpdateExpense: write(({ state, storage }: RpcContext, token: string | null, id: unknown, input: unknown) =>
      authorized(state, storage, token, true, (userId) => expenses.updateExpense(storage, userId, id, input))),
    catatbarengDeleteExpense: write(({ state, storage }: RpcContext, token: string | null, id: unknown, input: unknown) =>
      authorized(state, storage, token, true, (userId) => expenses.deleteExpense(storage, userId, id, input))),
    catatbarengCreateCategory: write(({ state, storage }: RpcContext, token: string | null, input: unknown) =>
      authorized(state, storage, token, true, (id) => expenses.createCategory(storage, id, input))),
    catatbarengUpdateCategory: write(({ state, storage }: RpcContext, token: string | null, id: unknown, input: unknown) =>
      authorized(state, storage, token, true, (userId) => expenses.updateCategory(storage, userId, id, input))),
  },
  // The upgrade from routes/api/events.ts; the session is read only.
  fetch: async ({ state, sql }, request) => new URL(request.url).pathname === '/api/events'
    ? realtime.connect(state, sql, await sessionHash(request.headers.get('X-Session-Token')))
    : null,
  webSocketMessage: ({ sql }, socket) => realtime.receive(sql, socket),
  webSocketClose: (_, socket, code) => socket.close(code === 1005 || code === 1006 ? 1000 : code),
  webSocketError: (_, socket) => socket.close(1011, 'Koneksi berakhir'),
  afterWrite: ({ state, sql }, method) => { if (NOTIFY_AFTER.has(method)) realtime.notify(state, sql) },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
