import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { getSetting } from '@/features/settings/read'
import type { ApiPatch, GoogleConnection, Operation } from './contract'
import * as sheetapi from './server'

const plugin = definePlugin({
  name: 'sheetapi',
  after: ['auth', 'settings'],
  serverApi: { prefix: '/api/v1', cors: true, error: c => c.json({ error: 'Internal server error' }, 500, { 'Cache-Control': 'no-store' }) },
  rowlessTables: ['sheetapi_usage_daily'],
  migrations: [{
    name: 'sheetapi_0001_init',
    sql: `CREATE TABLE sheetapi_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      client_email TEXT NOT NULL,
      project_id TEXT NOT NULL DEFAULT '',
      key_id TEXT NOT NULL UNIQUE,
      private_key_enc TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 0 CHECK(is_default IN (0, 1)),
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE UNIQUE INDEX sheetapi_one_default ON sheetapi_accounts(is_default) WHERE is_default = 1;
    CREATE TABLE sheetapi_tokens (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id INTEGER NOT NULL REFERENCES sheetapi_accounts(id) ON DELETE RESTRICT,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      token_prefix TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
      last_used_at INTEGER,
      created_at INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE INDEX sheetapi_tokens_account ON sheetapi_tokens(account_id);`,
  }, {
    name: 'sheetapi_0002_apis',
    sql: `CREATE TABLE sheetapi_apis (
      id TEXT PRIMARY KEY NOT NULL,
      spreadsheet_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0, 1)),
      public_read INTEGER NOT NULL DEFAULT 0 CHECK(public_read IN (0, 1)),
      can_read INTEGER NOT NULL DEFAULT 1 CHECK(can_read IN (0, 1)),
      can_search INTEGER NOT NULL DEFAULT 1 CHECK(can_search IN (0, 1)),
      can_create INTEGER NOT NULL DEFAULT 0 CHECK(can_create IN (0, 1)),
      can_update INTEGER NOT NULL DEFAULT 0 CHECK(can_update IN (0, 1)),
      can_delete INTEGER NOT NULL DEFAULT 0 CHECK(can_delete IN (0, 1)),
      key_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL DEFAULT (unixepoch()),
      updated_at INTEGER NOT NULL DEFAULT (unixepoch())
    );
    CREATE TABLE sheetapi_usage_daily (
      api_id TEXT NOT NULL REFERENCES sheetapi_apis(id) ON DELETE CASCADE,
      day_utc TEXT NOT NULL,
      request_count INTEGER NOT NULL,
      PRIMARY KEY (api_id, day_utc)
    );
    CREATE INDEX sheetapi_usage_expiry ON sheetapi_usage_daily(day_utc);
    DROP TABLE sheetapi_tokens;
    DROP TABLE sheetapi_accounts;
    DELETE FROM settings WHERE key = 'sheetapi.publicDocs';`,
  }],
  rpc: {
    sheetapiTzOffset: read(({ sql }: RpcContext) => getSetting(sql, 'sheetapi.tzOffset')),
    sheetapiGoogleStatus: read(({ storage, env }: RpcContext) => sheetapi.googleStatus(storage, env)),
    sheetapiGoogleConnection: read(({ storage, env }: RpcContext) => sheetapi.googleConnection(storage, env)),
    sheetapiSaveGoogle: write(({ storage, env }: RpcContext, connection: GoogleConnection, actorId: number) => sheetapi.saveGoogle(storage, env, connection, actorId)),
    sheetapiApiPage: read(({ sql }: RpcContext, query: string) => sheetapi.apiPage(sql, query)),
    sheetapiGetApi: read(({ sql }: RpcContext, id: string) => sheetapi.getApi(sql, id)),
    sheetapiGetApiDetail: read(({ sql }: RpcContext, id: string) => sheetapi.getApiDetail(sql, id)),
    sheetapiCreateApi: write(({ storage, env }: RpcContext, spreadsheetId: string, name: string, revision: string) => sheetapi.createApi(storage, env, spreadsheetId, name, revision)),
    sheetapiUpdateApi: write(({ storage, env }: RpcContext, id: string, patch: ApiPatch, revision?: string) => sheetapi.updateApi(storage, env, id, patch, revision)),
    sheetapiDeleteApi: write(({ sql }: RpcContext, id: string) => sheetapi.deleteApi(sql, id)),
    sheetapiRotateKey: write(({ sql }: RpcContext, id: string) => sheetapi.rotateKey(sql, id)),
    sheetapiAuthorize: read(({ storage, env }: RpcContext, id: string, operation: Operation, key: string | null) => sheetapi.authorize(storage, env, id, operation, key)),
    // Writes no rows here (the turns are kept in memory), so it does not hold the backup lock while Google answers.
    sheetapiExclusive: read(({ sql }: RpcContext, spreadsheetId: string, work: () => Promise<void>) => sheetapi.exclusive(sql, spreadsheetId, work)),
    sheetapiRecordUsage: write(({ storage }: RpcContext, id: string, day: string) => sheetapi.recordUsage(storage, id, day)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
