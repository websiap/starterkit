import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { Actor } from '@/features/sites/contract'
import type { ReportInput } from './contract'
import * as reports from './server'

const NOW = `(strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`

// Client reports (SPEC section 11): a client and a month give a stored report with a secret link (90 days, revocable),
// printed from the browser and emailed through the mail plugin's outbox.
const plugin = definePlugin({
  name: 'reports',
  after: ['sites', 'monitor', 'mail', 'sitebackup'],
  migrations: [
    {
      // `data` is the whole report, worked out once (TC-34). The client's name and email are copied: the report stays
      // when the client is changed or deleted. `token` is the link's secret, kept so an admin can copy it again.
      name: 'reports_0001_reports',
      sql: `CREATE TABLE rep_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    client_id INTEGER REFERENCES sit_clients(id) ON DELETE SET NULL,
    client_name TEXT NOT NULL,
    client_email TEXT NOT NULL DEFAULT '',
    period_label TEXT NOT NULL,
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    time_zone TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '' CHECK(length(note) <= 5000),
    data TEXT NOT NULL CHECK(json_valid(data)),
    token TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    revoked_at TEXT,
    emailed_at TEXT,
    created_by TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT ${NOW}
  );
  CREATE INDEX rep_reports_created ON rep_reports(created_at);`,
    },
  ],
  rpc: {
    reportsList: read(({ sql }: RpcContext, actor: Actor) => reports.listReports(sql, actor)),
    reportsGet: read(({ sql }: RpcContext, actor: Actor, id: number) => reports.getReport(sql, actor, id)),
    reportsPublic: read(({ sql }: RpcContext, token: string) => reports.publicReport(sql, token)),
    reportsCreate: write(({ sql }: RpcContext, actor: Actor, input: ReportInput) => reports.createReport(sql, actor, input)),
    reportsRevoke: write(({ sql }: RpcContext, actor: Actor, id: number) => reports.revokeReport(sql, actor, id)),
    reportsDelete: write(({ sql }: RpcContext, actor: Actor, id: number) => reports.deleteReport(sql, actor, id)),
    reportsEmail: write(({ sql }: RpcContext, actor: Actor, id: number, origin: string) => reports.emailReport(sql, actor, id, origin)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
