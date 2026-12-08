import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import { getSetting } from '@/features/settings/read'
import type { AccountInput, AccountPatch, TokenInput, TokenPatch } from './contract'
import * as sheetapi from './server'

const plugin = definePlugin({
  name: 'sheetapi',
  after: ['auth', 'settings'],
  serverApi: { prefix: '/api/v1', cors: true, error: c => c.json({ error: 'Internal server error' }, 500) },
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
  }],
  rpc: {
    sheetapiOverview: read(({ sql }: RpcContext) => sheetapi.overview(sql)),
    sheetapiTzOffset: read(({ sql }: RpcContext) => getSetting(sql, 'sheetapi.tzOffset')),
    sheetapiPublicDocs: read(({ sql }: RpcContext) => getSetting(sql, 'sheetapi.publicDocs')),
    sheetapiListAccounts: read(({ sql }: RpcContext) => sheetapi.listAccounts(sql)),
    sheetapiAccountsPage: read(({ sql }: RpcContext, query: string) => sheetapi.accountsPage(sql, query)),
    sheetapiGetAccount: read(({ sql }: RpcContext, id: number) => sheetapi.getAccount(sql, id)),
    sheetapiCreateAccount: write(({ sql, env }: RpcContext, input: AccountInput) => sheetapi.createAccount(sql, env.SETTINGS_KEY, input)),
    sheetapiUpdateAccount: write(({ storage, env }: RpcContext, id: number, patch: AccountPatch) => sheetapi.updateAccount(storage, env.SETTINGS_KEY, id, patch)),
    sheetapiDeleteAccount: write(({ storage }: RpcContext, id: number) => sheetapi.deleteAccount(storage, id)),
    sheetapiAccountAccess: read(({ sql, env }: RpcContext, id?: number) => sheetapi.accountAccess(sql, env.SETTINGS_KEY, id)),
    sheetapiListTokens: read(({ sql }: RpcContext, query?: string) => sheetapi.listTokens(sql, query)),
    sheetapiCreateToken: write(({ sql }: RpcContext, input: TokenInput) => sheetapi.createToken(sql, input)),
    sheetapiUpdateToken: write(({ sql }: RpcContext, id: number, patch: TokenPatch) => sheetapi.updateToken(sql, id, patch)),
    sheetapiDeleteToken: write(({ sql }: RpcContext, id: number) => sheetapi.deleteToken(sql, id)),
    sheetapiResolveToken: read(({ sql, env }: RpcContext, plaintext: string) => sheetapi.resolveToken(sql, env.SETTINGS_KEY, plaintext)),
    sheetapiTouchToken: write(({ sql }: RpcContext, id: number) => sheetapi.touchToken(sql, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
