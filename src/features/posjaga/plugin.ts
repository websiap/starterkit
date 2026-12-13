import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { ExitInput, FileInput, Op, Slot, UpdateInput } from './contract'
import * as admin from './server-admin'
import * as files from './server-files'
import * as shifts from './server'

// Report tables reference users(id) without a cascade on purpose: an account with history cannot be deleted.
const plugin = definePlugin({
  name: 'posjaga',
  after: ['auth'],
  migrations: [
    {
      name: 'posjaga_0001_reports',
      sql: `CREATE TABLE pj_schedule (
    position INTEGER PRIMARY KEY,
    slot_id TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    starts TEXT NOT NULL,
    ends TEXT NOT NULL
  );
  CREATE TABLE pj_shifts (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    slot_id TEXT NOT NULL,
    slot_name TEXT NOT NULL,
    starts TEXT NOT NULL,
    ends TEXT NOT NULL,
    started_at INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'submitted')),
    submitted_at INTEGER,
    received_at INTEGER,
    data TEXT NOT NULL DEFAULT '{}',
    start_lat REAL, start_lng REAL, submit_lat REAL, submit_lng REAL,
    updated_at INTEGER NOT NULL DEFAULT (unixepoch()),
    CHECK((status = 'submitted') = (submitted_at IS NOT NULL))
  );
  CREATE UNIQUE INDEX pj_shifts_one_open ON pj_shifts(user_id) WHERE status = 'draft';
  CREATE INDEX pj_shifts_user ON pj_shifts(user_id, submitted_at DESC);
  CREATE INDEX pj_shifts_submitted ON pj_shifts(submitted_at DESC) WHERE status = 'submitted';
  CREATE TABLE pj_applied_ops (
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    op_id TEXT NOT NULL,
    applied_at INTEGER NOT NULL DEFAULT (unixepoch()),
    PRIMARY KEY (user_id, op_id)
  ) WITHOUT ROWID;
  CREATE TABLE pj_visits (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    shift_id TEXT NOT NULL REFERENCES pj_shifts(id),
    type TEXT NOT NULL CHECK(type IN ('guardian', 'external')),
    name TEXT NOT NULL,
    people INTEGER NOT NULL CHECK(people > 0),
    overnight INTEGER NOT NULL CHECK(overnight IN (0, 1)),
    arrived_at INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX pj_visits_shift ON pj_visits(shift_id);
  CREATE INDEX pj_visits_arrived ON pj_visits(arrived_at DESC);
  CREATE TABLE pj_visit_exits (
    id TEXT PRIMARY KEY,
    visit_id TEXT NOT NULL REFERENCES pj_visits(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    shift_id TEXT REFERENCES pj_shifts(id),
    people INTEGER NOT NULL CHECK(people > 0),
    exited_at INTEGER NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX pj_visit_exits_visit ON pj_visit_exits(visit_id);
  CREATE INDEX pj_visit_exits_shift ON pj_visit_exits(shift_id);
  CREATE TABLE pj_visit_stays (
    id TEXT PRIMARY KEY,
    visit_id TEXT NOT NULL REFERENCES pj_visits(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    shift_id TEXT REFERENCES pj_shifts(id),
    overnight INTEGER NOT NULL CHECK(overnight IN (0, 1)),
    changed_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX pj_visit_stays_visit ON pj_visit_stays(visit_id);
  CREATE INDEX pj_visit_stays_shift ON pj_visit_stays(shift_id);
  CREATE TABLE pj_incidents (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    shift_id TEXT NOT NULL REFERENCES pj_shifts(id),
    occurred_at INTEGER NOT NULL,
    place TEXT NOT NULL,
    description TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new', 'handled', 'closed')),
    lat REAL, lng REAL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch()),
    updated_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX pj_incidents_shift ON pj_incidents(shift_id);
  CREATE INDEX pj_incidents_occurred ON pj_incidents(occurred_at DESC);
  CREATE TABLE pj_incident_updates (
    id TEXT PRIMARY KEY,
    incident_id TEXT NOT NULL REFERENCES pj_incidents(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    shift_id TEXT REFERENCES pj_shifts(id),
    status TEXT NOT NULL CHECK(status IN ('handled', 'closed')),
    note TEXT NOT NULL DEFAULT '',
    changed_at INTEGER NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX pj_incident_updates_incident ON pj_incident_updates(incident_id);
  CREATE INDEX pj_incident_updates_shift ON pj_incident_updates(shift_id);
  CREATE TABLE pj_files (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    shift_id TEXT NOT NULL REFERENCES pj_shifts(id),
    kind TEXT NOT NULL CHECK(kind IN ('photo', 'audio')),
    owner_type TEXT NOT NULL CHECK(owner_type IN ('visit', 'incident', 'incident_update')),
    owner_id TEXT NOT NULL,
    r2_key TEXT NOT NULL,
    thumb_key TEXT,
    mime TEXT NOT NULL,
    size INTEGER NOT NULL,
    created_at INTEGER NOT NULL DEFAULT (unixepoch())
  );
  CREATE INDEX pj_files_owner ON pj_files(owner_id);`,
    },
  ],
  rpc: {
    posjagaState: read(({ sql }: RpcContext, userId: number) => shifts.state(sql, userId)),
    posjagaSync: write(({ storage }: RpcContext, userId: number, ops: ({ op: Op } | { op_id: string; error: string })[]) => shifts.sync(storage, userId, ops)),
    posjagaReports: read(({ sql }: RpcContext, userId: number, search: string) => shifts.reports(sql, search, userId)),
    posjagaAllReports: read(({ sql }: RpcContext, search: string) => shifts.reports(sql, search)),
    posjagaReport: read(({ sql }: RpcContext, id: string, userId?: number) => shifts.report(sql, id, userId)),
    posjagaSchedule: read(({ sql }: RpcContext) => shifts.schedule(sql)),
    posjagaSaveSchedule: write(({ storage }: RpcContext, slots: Slot[]) => shifts.saveSchedule(storage, slots)),
    posjagaCheckFile: read(({ sql }: RpcContext, userId: number, file: FileInput) => files.checkFile(sql, userId, file)),
    posjagaSaveFile: write(({ storage }: RpcContext, userId: number, file: FileInput & files.StoredFile) => files.saveFile(storage, userId, file)),
    posjagaFile: read(({ sql }: RpcContext, userId: number, isAdmin: boolean, id: string) => files.readableFile(sql, userId, isAdmin, id)),
    posjagaOverview: read(({ sql }: RpcContext, from: number) => admin.overview(sql, from)),
    posjagaOptions: read(({ sql }: RpcContext) => admin.options(sql)),
    posjagaGuests: read(({ sql }: RpcContext, search: string) => admin.guests(sql, search)),
    posjagaDeleteReport: write(({ storage }: RpcContext, id: string) => admin.deleteReport(storage, id)),
    posjagaGuestExit: write(({ storage }: RpcContext, userId: number, exit: ExitInput) => admin.guestExit(storage, userId, exit)),
    posjagaGuestOvernight: write(({ storage }: RpcContext, userId: number, visitId: string, overnight: boolean) => admin.guestOvernight(storage, userId, visitId, overnight)),
    posjagaIncidents: read(({ sql }: RpcContext, search: string) => admin.incidents(sql, search)),
    posjagaIncident: read(({ sql }: RpcContext, id: string) => admin.incident(sql, id)),
    posjagaIncidentUpdate: write(({ storage }: RpcContext, userId: number, id: string, update: UpdateInput) => admin.incidentUpdate(storage, userId, id, update)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
