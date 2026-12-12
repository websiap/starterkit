import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import * as mizwala from './server'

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
  ],
  rpc: {
    mizwalaCalendar: read(({ sql }: RpcContext) => mizwala.calendar(sql)),
    mizwalaSetMonthStart: write(({ sql }: RpcContext, input: { year: number; month: number; start: string | null }) => mizwala.setMonthStart(sql, input)),
    mizwalaAddAgenda: write(({ sql }: RpcContext, input: { date: string; name: string }) => mizwala.addAgenda(sql, input)),
    mizwalaDeleteAgenda: write(({ sql }: RpcContext, id: number) => mizwala.deleteAgenda(sql, id)),
    mizwalaSchedule: read(({ sql }: RpcContext) => mizwala.schedule(sql)),
    mizwalaImportSchedule: write(({ sql }: RpcContext, csv: string) => mizwala.importSchedule(sql, csv)),
    mizwalaClearSchedule: write(({ sql }: RpcContext) => mizwala.clearSchedule(sql)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
