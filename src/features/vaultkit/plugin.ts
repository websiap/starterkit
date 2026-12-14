import { definePlugin, read, write, type RpcContext, type RpcOf } from '@/server/plugin'
import type { RegisterInput } from './contract'
import * as vault from './server'

// A Bitwarden-compatible server (spike). Official clients use `https://<host>/api/bw` as their server URL, so every
// path they call (`/api`, `/identity`, `/notifications`) sits under this plugin's serverApi prefix.
const plugin = definePlugin({
  name: 'vaultkit',
  serverApi: {
    prefix: '/api/bw',
    cors: true,
    error: c => c.json({ message: 'Terjadi kesalahan server.', object: 'error' }, 500),
  },
  rowlessTables: ['vaultkit_refresh_tokens'],
  migrations: [{
    name: 'vaultkit_0001_init',
    sql: `CREATE TABLE vaultkit_accounts (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    key TEXT NOT NULL,
    private_key TEXT NOT NULL,
    public_key TEXT NOT NULL,
    kdf INTEGER NOT NULL,
    kdf_iterations INTEGER NOT NULL,
    kdf_memory INTEGER,
    kdf_parallelism INTEGER,
    security_stamp TEXT NOT NULL,
    revision_date TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE vaultkit_refresh_tokens (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES vaultkit_accounts(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE vaultkit_folders (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES vaultkit_accounts(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE vaultkit_ciphers (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES vaultkit_accounts(id) ON DELETE CASCADE,
    folder_id TEXT,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    deleted_at TEXT
  );
  CREATE INDEX vaultkit_ciphers_account ON vaultkit_ciphers(account_id);
  CREATE INDEX vaultkit_folders_account ON vaultkit_folders(account_id);`,
  }, {
    // The id clients give the user key (32 lowercase hex), set once after login.
    name: 'vaultkit_0002_user_key_id',
    sql: 'ALTER TABLE vaultkit_accounts ADD COLUMN user_key_id TEXT',
  }],
  rpc: {
    vaultkitRegister: write(({ sql }: RpcContext, input: RegisterInput) => vault.register(sql, input)),
    vaultkitAccountByEmail: read(({ sql }: RpcContext, email: string) => vault.accountByEmail(sql, email)),
    vaultkitAccount: read(({ sql }: RpcContext, id: string) => vault.accountById(sql, id)),
    vaultkitSaveRefreshToken: write(({ sql }: RpcContext, tokenHash: string, accountId: string, expiresAt: number) =>
      vault.saveRefreshToken(sql, tokenHash, accountId, expiresAt)),
    vaultkitRefreshTokenAccount: read(({ sql }: RpcContext, tokenHash: string) => vault.refreshTokenAccount(sql, tokenHash)),
    vaultkitSetUserKeyId: write(({ sql }: RpcContext, accountId: string, userKeyId: string) => vault.setUserKeyId(sql, accountId, userKeyId)),
    vaultkitVault: read(({ sql }: RpcContext, accountId: string) => vault.vault(sql, accountId)),
    vaultkitCipher: read(({ sql }: RpcContext, accountId: string, id: string) => vault.cipher(sql, accountId, id)),
    vaultkitSaveCipher: write(({ sql }: RpcContext, accountId: string, id: string | null, folderId: string | null, data: string) =>
      vault.saveCipher(sql, accountId, id, folderId, data)),
    vaultkitDeleteCipher: write(({ sql }: RpcContext, accountId: string, id: string, soft: boolean) => vault.deleteCipher(sql, accountId, id, soft)),
    vaultkitSaveFolder: write(({ sql }: RpcContext, accountId: string, id: string | null, name: string) => vault.saveFolder(sql, accountId, id, name)),
    vaultkitDeleteFolder: write(({ sql }: RpcContext, accountId: string, id: string) => vault.deleteFolder(sql, accountId, id)),
  },
})
export default plugin

declare module '@/server/db' {
  interface Db extends RpcOf<typeof plugin> {}
}
