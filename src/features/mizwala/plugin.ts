import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as mizwala from './server'
import * as screens from './screens'
import type { ScreenReport } from './contract'

// Writes after which screens fetch the snapshot again: Mizwala's own (minus those that change nothing a screen shows),
// settings, and the logo. A restored backup is not a plugin write: screens catch up on their next poll.
const QUIET = new Set(['mizwalaRequestPairing', 'mizwalaScreenSnapshot', 'mizwalaApproveScreen', 'mizwalaRenameScreen', 'mizwalaDeleteScreen'])
const changesScreens = (method: string) => (method.startsWith('mizwala') && !QUIET.has(method)) || method === 'saveSettings' || method.startsWith('brand')

// Mizwala, the mosque TV display (docs/mizwala/SPEC.md).
const plugin = definePlugin({
  name: 'mizwala',
  after: ['auth'],
  migrations: [
    {
      name: 'mizwala_0001_calendar',
      sql: `CREATE TABLE mizwala_month_starts (
    year INTEGER NOT NULL,
    month INTEGER NOT NULL CHECK(month BETWEEN 1 AND 12),
    start TEXT NOT NULL UNIQUE,
    PRIMARY KEY (year, month)
  );
  CREATE TABLE mizwala_agenda (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
  );
  CREATE INDEX mizwala_agenda_date ON mizwala_agenda(date);
  CREATE TABLE mizwala_schedule (
    date TEXT PRIMARY KEY,
    imsak INTEGER,
    subuh INTEGER NOT NULL,
    terbit INTEGER,
    dzuhur INTEGER NOT NULL,
    ashar INTEGER NOT NULL,
    maghrib INTEGER NOT NULL,
    isya INTEGER NOT NULL
  );`,
    },
    {
      name: 'mizwala_0002_screens',
      sql: `CREATE TABLE mizwala_screens (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
    token_hash TEXT NOT NULL UNIQUE,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    revoked_at TEXT,
    last_seen_at TEXT,
    applied_version TEXT,
    storage_free INTEGER,
    app_version TEXT
  );
  CREATE TABLE mizwala_pairings (
    code TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL
  );`,
    },
    {
      name: 'mizwala_0003_ticker',
      sql: `CREATE TABLE mizwala_ticker (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    position INTEGER NOT NULL,
    label TEXT NOT NULL DEFAULT '' CHECK(length(label) <= 40),
    text TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 300),
    enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN (0, 1))
  );`,
    },
  ],
  rowlessTables: ['mizwala_pairings'],
  rpc: {
    mizwalaCalendar: read(({ sql }: RpcContext) => mizwala.calendar(sql)),
    mizwalaSetMonthStart: write(({ sql }: RpcContext, input: { year: number; month: number; start: string | null }) => mizwala.setMonthStart(sql, input)),
    mizwalaAddAgenda: write(({ sql }: RpcContext, input: { date: string; name: string }) => mizwala.addAgenda(sql, input)),
    mizwalaDeleteAgenda: write(({ sql }: RpcContext, id: number) => mizwala.deleteAgenda(sql, id)),
    mizwalaSchedule: read(({ sql }: RpcContext) => mizwala.schedule(sql)),
    mizwalaImportSchedule: write(({ sql }: RpcContext, csv: string) => mizwala.importSchedule(sql, csv)),
    mizwalaClearSchedule: write(({ sql }: RpcContext) => mizwala.clearSchedule(sql)),
    mizwalaRequestPairing: write(({ storage }: RpcContext, tokenHash: string, clientKey: string) => screens.requestPairing(storage, tokenHash, clientKey)),
    mizwalaScreenState: read(({ sql }: RpcContext, tokenHash: string) => screens.screenState(sql, tokenHash)),
    mizwalaScreenSnapshot: write(({ sql }: RpcContext, tokenHash: string, report: ScreenReport) => screens.screenSnapshot(sql, tokenHash, report)),
    mizwalaScreens: read(({ sql }: RpcContext) => screens.listScreens(sql)),
    mizwalaApproveScreen: write(({ sql }: RpcContext, input: { code: string; name: string }) => screens.approveScreen(sql, input)),
    mizwalaRenameScreen: write(({ sql }: RpcContext, id: number, name: string) => screens.renameScreen(sql, id, name)),
    mizwalaRevokeScreen: write(({ sql }: RpcContext, id: number) => screens.revokeScreen(sql, id)),
    mizwalaDeleteScreen: write(({ sql }: RpcContext, id: number) => screens.deleteScreen(sql, id)),
    mizwalaTicker: read(({ sql }: RpcContext) => mizwala.ticker(sql)),
    mizwalaAddTicker: write(({ sql }: RpcContext, input: { label: string; text: string; enabled: boolean }) => mizwala.addTicker(sql, input)),
    mizwalaUpdateTicker: write(({ sql }: RpcContext, id: number, input: { label: string; text: string; enabled: boolean }) => mizwala.updateTicker(sql, id, input)),
    mizwalaMoveTicker: write(({ sql }: RpcContext, id: number, direction: -1 | 1) => mizwala.moveTicker(sql, id, direction)),
    mizwalaDeleteTicker: write(({ sql }: RpcContext, id: number) => mizwala.deleteTicker(sql, id)),
    mizwalaTestPhase: read(({ state }: RpcContext, phase: string | null) => screens.sendTest(state, phase)),
  },
  init: ({ state }) => state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')),
  fetch: ({ state, sql }, request) => new URL(request.url).pathname === '/api/tv/live'
    ? screens.connect(state, sql, request.headers.get('X-Screen-Hash') ?? '')
    : null,
  webSocketClose: (_, socket, code) => socket.close(code === 1005 || code === 1006 ? 1000 : code),
  webSocketError: (_, socket) => socket.close(1011, 'Koneksi berakhir'),
  afterWrite: ({ state, sql }, method) => { if (changesScreens(method)) screens.notify(state, sql) },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
